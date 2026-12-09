"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  biometricConsents,
  faceTemplates,
  notifications,
  studentEnrollments,
  students,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { env } from "@/config/env";
import {
  assertRole,
  AuthorizationError,
  getAppUser,
  getTeacherAssignedSectionIds,
} from "@/lib/auth/session";
import { enrollFaceFrames } from "@/lib/face-client/client";
import { logAudit } from "@/lib/audit/logger";
import type { ActionResult } from "@/types";

const consentSchema = z.object({
  targetUserId: z.string().uuid(),
  status: z.enum(["granted", "withdrawn", "declined"]),
  isMinor: z.boolean().default(true),
  guardianName: z.string().trim().max(255).optional().or(z.literal("")),
  guardianRelationship: z.string().trim().max(64).optional().or(z.literal("")),
  guardianConsentVerified: z.boolean().default(false),
  consentNotes: z.string().trim().max(500).optional().or(z.literal("")),
});

const enrollSchema = z.object({
  targetUserId: z.string().uuid(),
  framesBase64: z.array(z.string().min(32)).min(1).max(5),
});

async function assertCanManageUserBiometrics(
  actorUserId: string,
  actorRole: string,
  targetUserId: string,
  allowSelf: boolean
): Promise<void> {
  if (actorRole === USER_ROLES.ADMIN) return;
  if (allowSelf && actorUserId === targetUserId) return;

  if (actorRole === USER_ROLES.TEACHER) {
    const assignedSections = await getTeacherAssignedSectionIds(actorUserId);
    if (assignedSections.length > 0) {
      const [match] = await db
        .select({ id: studentEnrollments.id })
        .from(studentEnrollments)
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .where(
          and(
            eq(students.userId, targetUserId),
            eq(studentEnrollments.status, "active"),
            inArray(studentEnrollments.sectionId, assignedSections)
          )
        )
        .limit(1);
      if (match) return;
    }
  }

  throw new AuthorizationError(
    "You are not authorized to manage biometric data for this user.",
    403
  );
}

/**
 * Records explicit informed biometric consent or withdrawal/opt-out.
 * Withdrawing or declining consent immediately deletes any stored face template
 * inside the same database transaction.
 */
export async function recordBiometricConsentAction(
  formData: FormData
): Promise<ActionResult<{ templatePurged: boolean }>> {
  try {
    const session = await getAppUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    const parsed = consentSchema.safeParse({
      targetUserId:
        formData.get("targetUserId")?.toString() || session.appUser.id,
      status: formData.get("status")?.toString() ?? "",
      isMinor: formData.get("isMinor") !== "false",
      guardianName: formData.get("guardianName")?.toString() ?? "",
      guardianRelationship: formData.get("guardianRelationship")?.toString() ?? "",
      guardianConsentVerified:
        formData.get("guardianConsentVerified") === "true" ||
        formData.get("guardianConsentVerified") === "on",
      consentNotes: formData.get("consentNotes")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid biometric consent input." };
    }

    const d = parsed.data;
    await assertCanManageUserBiometrics(
      session.appUser.id,
      session.appUser.role,
      d.targetUserId,
      true
    );

    if (d.status === "granted" && d.isMinor && !d.guardianConsentVerified) {
      return {
        success: false,
        error: "Guardian consent confirmation is required for minor students.",
      };
    }

    const templatePurged = await db.transaction(async (tx) => {
      let purged = false;

      if (d.status !== "granted") {
        const deleted = await tx
          .delete(faceTemplates)
          .where(eq(faceTemplates.userId, d.targetUserId))
          .returning({ id: faceTemplates.id });
        purged = deleted.length > 0;
      }

      const [consentRow] = await tx
        .insert(biometricConsents)
        .values({
          userId: d.targetUserId,
          status: d.status,
          isMinor: d.isMinor,
          guardianName: d.guardianName || null,
          guardianRelationship: d.guardianRelationship || null,
          guardianConsentVerified: d.guardianConsentVerified,
          recordedByUserId: session.appUser.id,
          consentNotes: d.consentNotes || null,
        })
        .returning({ id: biometricConsents.id });

      await tx
        .update(students)
        .set({
          alternativeAttendanceOnly: d.status !== "granted",
          updatedAt: new Date(),
        })
        .where(eq(students.userId, d.targetUserId));

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action:
          d.status === "granted"
            ? "BIOMETRIC_CONSENT_GRANTED"
            : "BIOMETRIC_CONSENT_WITHDRAWN",
        entityType: "biometric_consent",
        entityId: consentRow?.id ?? d.targetUserId,
        details: { targetUserId: d.targetUserId, status: d.status, templatePurged: purged },
      });

      if (purged) {
        await logAudit(tx, {
          actorUserId: session.appUser.id,
          actorRole: session.appUser.role,
          action: "FACE_TEMPLATE_DELETED_ON_CONSENT_WITHDRAWAL",
          entityType: "face_template",
          entityId: d.targetUserId,
        });
      }

      return purged;
    });

    revalidatePath("/biometrics");
    revalidatePath("/attendance");
    return { success: true, data: { templatePurged } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not save biometric consent preference." };
  }
}

export async function enrollFaceTemplateAction(payload: {
  targetUserId: string;
  framesBase64: string[];
}): Promise<ActionResult<{ qualityScore: number; samplesCount: number }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);

    const parsed = enrollSchema.safeParse(payload);
    if (!parsed.success) {
      return { success: false, error: "Provide 1–5 valid camera frames for enrollment." };
    }

    const { targetUserId, framesBase64 } = parsed.data;
    await assertCanManageUserBiometrics(
      session.appUser.id,
      session.appUser.role,
      targetUserId,
      false
    );

    // Verify latest consent is explicitly granted
    const [latestConsent] = await db
      .select()
      .from(biometricConsents)
      .where(eq(biometricConsents.userId, targetUserId))
      .orderBy(desc(biometricConsents.recordedAt))
      .limit(1);

    if (!latestConsent || latestConsent.status !== "granted") {
      return {
        success: false,
        error: "Active informed biometric consent must be recorded before enrollment.",
      };
    }

    // Call Python FastAPI service (frames processed strictly in memory)
    const enrolled = await enrollFaceFrames(framesBase64);

    const retentionExpiresAt = new Date(
      Date.now() + env.BIOMETRIC_RETENTION_DAYS * 24 * 60 * 60 * 1000
    );

    await db.transaction(async (tx) => {
      // Re-verify active consent inside transaction to prevent TOCTOU race if consent was withdrawn mid-enrollment
      const [currentConsent] = await tx
        .select({ id: biometricConsents.id, status: biometricConsents.status })
        .from(biometricConsents)
        .where(eq(biometricConsents.userId, targetUserId))
        .orderBy(desc(biometricConsents.recordedAt))
        .limit(1);

      if (!currentConsent || currentConsent.status !== "granted") {
        throw new Error(
          "Biometric consent is no longer active. Template enrollment aborted."
        );
      }

      const [persisted] = await tx
        .insert(faceTemplates)
        .values({
          userId: targetUserId,
          encryptedTemplate: enrolled.encrypted_template,
          templateHash: enrolled.template_hash,
          algorithmVersion: enrolled.algorithm_version,
          samplesCount: enrolled.samples_count,
          qualityScore: enrolled.quality_score,
          consentId: currentConsent.id,
          enrolledByUserId: session.appUser.id,
          retentionExpiresAt,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: faceTemplates.userId,
          set: {
            encryptedTemplate: enrolled.encrypted_template,
            templateHash: enrolled.template_hash,
            algorithmVersion: enrolled.algorithm_version,
            samplesCount: enrolled.samples_count,
            qualityScore: enrolled.quality_score,
            consentId: currentConsent.id,
            enrolledByUserId: session.appUser.id,
            retentionExpiresAt,
            updatedAt: new Date(),
          },
        })
        .returning({ id: faceTemplates.id });

      if (!persisted) {
        throw new Error("Encrypted face template could not be persisted.");
      }

      await tx.insert(notifications).values({
        recipientUserId: targetUserId,
        type: "announcement",
        title: "Face Enrollment Completed",
        message:
          "Your encrypted face recognition template has been saved. You can withdraw consent or switch to manual attendance at any time.",
        linkUrl: "/biometrics",
        createdByUserId: session.appUser.id,
      });

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "FACE_TEMPLATE_ENROLLED",
        entityType: "face_template",
        entityId: targetUserId,
        details: {
          algorithmVersion: enrolled.algorithm_version,
          samplesCount: enrolled.samples_count,
          qualityScore: enrolled.quality_score,
        },
      });
    });

    revalidatePath("/biometrics");
    return {
      success: true,
      data: {
        qualityScore: enrolled.quality_score,
        samplesCount: enrolled.samples_count,
      },
    };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    const errMessage =
      error instanceof Error ? error.message : "Biometric enrollment failed.";
    // Notify the responsible operator of enrollment failure (best-effort)
    try {
      const actorSession = await getAppUser();
      if (actorSession) {
        await db.insert(notifications).values({
          recipientUserId: actorSession.appUser.id,
          type: "announcement",
          title: "Face Enrollment Failed",
          message: `Biometric enrollment could not be completed: ${errMessage}`,
          linkUrl: "/biometrics",
          createdByUserId: actorSession.appUser.id,
        });
      }
    } catch {
      // Do not mask primary enrollment error
    }
    return {
      success: false,
      error: errMessage,
    };
  }
}

export async function deleteFaceTemplateAction(
  targetUserId: string
): Promise<ActionResult> {
  try {
    const session = await getAppUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    if (!z.string().uuid().safeParse(targetUserId).success) {
      return { success: false, error: "Invalid user ID." };
    }

    if (
      session.appUser.role !== USER_ROLES.ADMIN &&
      session.appUser.id !== targetUserId
    ) {
      return {
        success: false,
        error: "Only an Administrator or the user themselves may delete a biometric template.",
      };
    }

    await db.transaction(async (tx) => {
      const deleted = await tx
        .delete(faceTemplates)
        .where(eq(faceTemplates.userId, targetUserId))
        .returning({ id: faceTemplates.id });

      if (deleted.length > 0) {
        await logAudit(tx, {
          actorUserId: session.appUser.id,
          actorRole: session.appUser.role,
          action: "FACE_TEMPLATE_DELETED",
          entityType: "face_template",
          entityId: targetUserId,
        });
      }
    });

    revalidatePath("/biometrics");
    return { success: true };
  } catch {
    return { success: false, error: "Could not delete biometric template." };
  }
}
