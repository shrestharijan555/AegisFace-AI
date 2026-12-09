"use server";

import { revalidatePath } from "next/cache";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  academicSessions,
  classes,
  sections,
  studentEnrollments,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { assertRole, AuthorizationError } from "@/lib/auth/session";
import {
  academicSessionSchema,
  schoolClassSchema,
  sectionSchema,
  STANDARD_CLASSES,
} from "@/lib/academics/validation";
import { logAudit } from "@/lib/audit/logger";
import type { ActionResult } from "@/types";

export async function createAcademicSessionAction(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const parsed = academicSessionSchema.safeParse({
      name: formData.get("name")?.toString() ?? "",
      startDate: formData.get("startDate")?.toString() ?? "",
      endDate: formData.get("endDate")?.toString() ?? "",
      isCurrent: formData.get("isCurrent") === "true" || formData.get("isCurrent") === "on",
      provisionStandardClasses:
        formData.get("provisionStandardClasses") !== "false",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid academic session details." };
    }

    const { name, startDate, endDate, isCurrent, provisionStandardClasses } = parsed.data;

    const createdId = await db.transaction(async (tx) => {
      if (isCurrent) {
        await tx
          .update(academicSessions)
          .set({ isCurrent: false, updatedAt: new Date() })
          .where(eq(academicSessions.isCurrent, true));
      }

      const [created] = await tx
        .insert(academicSessions)
        .values({
          name,
          startDate,
          endDate,
          isCurrent,
          isActive: true,
        })
        .returning({ id: academicSessions.id });

      if (!created) {
        throw new Error("Failed to create academic session.");
      }

      if (provisionStandardClasses) {
        const insertedClasses = await tx
          .insert(classes)
          .values(
            STANDARD_CLASSES.map((std) => ({
              academicSessionId: created.id,
              name: std.name,
              numericLevel: std.numericLevel,
              isActive: true,
            }))
          )
          .returning({ id: classes.id });

        if (insertedClasses.length > 0) {
          await tx.insert(sections).values(
            insertedClasses.flatMap((cls) => [
              { classId: cls.id, name: "A", isActive: true },
              { classId: cls.id, name: "B", isActive: true },
              { classId: cls.id, name: "C", isActive: true },
            ])
          );
        }
      }

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "ACADEMIC_SESSION_CREATED",
        entityType: "academic_session",
        entityId: created.id,
        details: { name, startDate, endDate, isCurrent, provisionStandardClasses },
      });

      return created.id;
    });

    revalidatePath("/academics/sessions");
    revalidatePath("/academics/classes");
    revalidatePath("/dashboard/admin");
    return { success: true, data: { id: createdId } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: "Could not create academic session. Ensure the name is unique.",
    };
  }
}

export async function setCurrentAcademicSessionAction(
  sessionId: string
): Promise<ActionResult> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);
    if (!z.string().uuid().safeParse(sessionId).success) {
      return { success: false, error: "Invalid academic session ID." };
    }

    const updated = await db.transaction(async (tx) => {
      const target = await tx.query.academicSessions.findFirst({
        where: eq(academicSessions.id, sessionId),
        columns: { id: true },
      });
      if (!target) {
        return false;
      }

      await tx
        .update(academicSessions)
        .set({ isCurrent: false, updatedAt: new Date() })
        .where(eq(academicSessions.isCurrent, true));

      await tx
        .update(academicSessions)
        .set({ isCurrent: true, isActive: true, updatedAt: new Date() })
        .where(eq(academicSessions.id, sessionId));

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "ACADEMIC_SESSION_SET_CURRENT",
        entityType: "academic_session",
        entityId: sessionId,
      });

      return true;
    });

    if (!updated) {
      return { success: false, error: "Academic session not found." };
    }

    revalidatePath("/academics/sessions");
    revalidatePath("/dashboard/admin");
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not update current academic session." };
  }
}

export async function createClassAction(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const parsed = schoolClassSchema.safeParse({
      academicSessionId: formData.get("academicSessionId")?.toString() ?? "",
      name: formData.get("name")?.toString() ?? "",
      numericLevel: formData.get("numericLevel")?.toString() ?? "0",
      description: formData.get("description")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid class details." };
    }

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(classes)
        .values({
          academicSessionId: parsed.data.academicSessionId,
          name: parsed.data.name,
          numericLevel: parsed.data.numericLevel,
          description: parsed.data.description || null,
          isActive: true,
        })
        .returning({ id: classes.id });

      if (!created) throw new Error("Class insert failed.");

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "CLASS_CREATED",
        entityType: "class",
        entityId: created.id,
        details: { name: parsed.data.name, numericLevel: parsed.data.numericLevel },
      });

      return created.id;
    });

    revalidatePath("/academics/classes");
    return { success: true, data: { id: createdId } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: "Could not create class. Ensure class name is unique within the session.",
    };
  }
}

export async function createSectionAction(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const rawCapacity = formData.get("capacity")?.toString();
    const parsed = sectionSchema.safeParse({
      classId: formData.get("classId")?.toString() ?? "",
      name: formData.get("name")?.toString() ?? "",
      roomNumber: formData.get("roomNumber")?.toString() ?? "",
      capacity: rawCapacity ? Number(rawCapacity) : undefined,
      classTeacherId: formData.get("classTeacherId")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid section details." };
    }

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(sections)
        .values({
          classId: parsed.data.classId,
          name: parsed.data.name,
          roomNumber: parsed.data.roomNumber || null,
          capacity: parsed.data.capacity ?? null,
          classTeacherId: parsed.data.classTeacherId || null,
          isActive: true,
        })
        .returning({ id: sections.id });

      if (!created) throw new Error("Section insert failed.");

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "SECTION_CREATED",
        entityType: "section",
        entityId: created.id,
        details: { classId: parsed.data.classId, name: parsed.data.name },
      });

      return created.id;
    });

    revalidatePath("/academics/classes");
    return { success: true, data: { id: createdId } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: "Could not create section. Ensure section name is unique for this class.",
    };
  }
}

export async function toggleSectionStatusAction(
  sectionId: string,
  nextActive: boolean
): Promise<ActionResult> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);
    if (!z.string().uuid().safeParse(sectionId).success) {
      return { success: false, error: "Invalid section ID." };
    }

    if (!nextActive) {
      const [enrollmentCount] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(studentEnrollments)
        .where(
          and(
            eq(studentEnrollments.sectionId, sectionId),
            eq(studentEnrollments.status, "active")
          )
        );

      if ((enrollmentCount?.count ?? 0) > 0) {
        return {
          success: false,
          error:
            "Cannot deactivate a section that currently has active enrolled students.",
        };
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .update(sections)
        .set({ isActive: nextActive, updatedAt: new Date() })
        .where(eq(sections.id, sectionId));

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: nextActive ? "SECTION_ACTIVATED" : "SECTION_DEACTIVATED",
        entityType: "section",
        entityId: sectionId,
      });
    });

    revalidatePath("/academics/classes");
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not update section status." };
  }
}
