"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  classes,
  notifications,
  sections,
  studentEnrollments,
  students,
  userProfiles,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { assertRole, AuthorizationError } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createStudentSchema,
  transferStudentSchema,
  updateStudentSchema,
} from "@/lib/academics/validation";
import { logAudit } from "@/lib/audit/logger";
import { getSchoolDateISO } from "@/lib/utils";
import type { ActionResult } from "@/types";

export async function createStudentAction(
  formData: FormData
): Promise<ActionResult<{ studentId: string; userId: string }>> {
  try {
    // Safe initial policy: strictly Admin-only student account provisioning
    const session = await assertRole([USER_ROLES.ADMIN]);

    const parsed = createStudentSchema.safeParse({
      fullName: formData.get("fullName")?.toString() ?? "",
      email: formData.get("email")?.toString() ?? "",
      password: formData.get("password")?.toString() ?? "",
      studentCode: formData.get("studentCode")?.toString() ?? "",
      academicSessionId: formData.get("academicSessionId")?.toString() ?? "",
      classId: formData.get("classId")?.toString() ?? "",
      sectionId: formData.get("sectionId")?.toString() ?? "",
      rollNumber: formData.get("rollNumber")?.toString() ?? "",
      guardianName: formData.get("guardianName")?.toString() ?? "",
      guardianPhone: formData.get("guardianPhone")?.toString() ?? "",
      guardianRelationship: formData.get("guardianRelationship")?.toString() ?? "",
      phone: formData.get("phone")?.toString() ?? "",
      dateOfBirth: formData.get("dateOfBirth")?.toString() ?? "",
      alternativeAttendanceOnly:
        formData.get("alternativeAttendanceOnly") === "true" ||
        formData.get("alternativeAttendanceOnly") === "on",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid student details." };
    }

    const adminSupabase = createAdminClient();
    if (!adminSupabase) {
      return {
        success: false,
        error:
          "Server account provisioning requires SUPABASE_SERVICE_ROLE_KEY to be configured.",
      };
    }

    const data = parsed.data;
    const normalizedEmail = data.email.toLowerCase();

    // Pre-check uniqueness and verify active section -> class -> session hierarchy
    const [existingEmail, existingCode, validTargetSection] = await Promise.all([
      db.query.users.findFirst({
        where: eq(users.email, normalizedEmail),
        columns: { id: true },
      }),
      db.query.students.findFirst({
        where: eq(students.studentCode, data.studentCode),
        columns: { id: true },
      }),
      db
        .select({ sectionId: sections.id })
        .from(sections)
        .innerJoin(classes, eq(sections.classId, classes.id))
        .where(
          and(
            eq(sections.id, data.sectionId),
            eq(sections.classId, data.classId),
            eq(classes.academicSessionId, data.academicSessionId),
            eq(sections.isActive, true)
          )
        )
        .limit(1),
    ]);

    if (existingEmail) {
      return { success: false, error: "An account with this email already exists." };
    }
    if (existingCode) {
      return { success: false, error: "This Student ID is already assigned." };
    }
    if (validTargetSection.length === 0) {
      return {
        success: false,
        error: "Selected section must be active and belong to the chosen class and academic session.",
      };
    }

    const { data: createdAuth, error: authError } =
      await adminSupabase.auth.admin.createUser({
        email: normalizedEmail,
        password: data.password,
        email_confirm: true,
        user_metadata: {
          full_name: data.fullName,
          role: USER_ROLES.STUDENT,
        },
      });

    if (authError || !createdAuth.user) {
      return {
        success: false,
        error: authError?.message ?? "Failed to create student authentication account.",
      };
    }

    const todayIso = getSchoolDateISO();

    try {
      const created = await db.transaction(async (tx) => {
        const [appUser] = await tx
          .insert(users)
          .values({
            supabaseAuthId: createdAuth.user.id,
            email: normalizedEmail,
            fullName: data.fullName,
            role: USER_ROLES.STUDENT,
            status: "active",
          })
          .returning({ id: users.id });

        if (!appUser) throw new Error("Failed to insert application user.");

        await tx.insert(userProfiles).values({
          userId: appUser.id,
          phone: data.phone || null,
          dateOfBirth: data.dateOfBirth || null,
        });

        const [studentRow] = await tx
          .insert(students)
          .values({
            userId: appUser.id,
            studentCode: data.studentCode,
            guardianName: data.guardianName || null,
            guardianPhone: data.guardianPhone || null,
            guardianRelationship: data.guardianRelationship || null,
            admissionDate: todayIso,
            alternativeAttendanceOnly: data.alternativeAttendanceOnly,
            isActive: true,
          })
          .returning({ id: students.id });

        if (!studentRow) throw new Error("Failed to insert student record.");

        await tx.insert(studentEnrollments).values({
          studentId: studentRow.id,
          academicSessionId: data.academicSessionId,
          classId: data.classId,
          sectionId: data.sectionId,
          rollNumber: data.rollNumber,
          status: "active",
          effectiveFrom: todayIso,
        });

        await tx.insert(notifications).values({
          recipientUserId: appUser.id,
          type: "account_created",
          title: "Welcome to AegisFace AI",
          message:
            "Your student account has been created. You can view your attendance history and submit attendance requests from your dashboard.",
          linkUrl: "/dashboard/student",
          createdByUserId: session.appUser.id,
        });

        await logAudit(tx, {
          actorUserId: session.appUser.id,
          actorRole: session.appUser.role,
          action: "STUDENT_CREATED",
          entityType: "student",
          entityId: studentRow.id,
          details: {
            studentCode: data.studentCode,
            classId: data.classId,
            sectionId: data.sectionId,
            rollNumber: data.rollNumber,
          },
        });

        return { studentId: studentRow.id, userId: appUser.id };
      });

      revalidatePath("/students");
      revalidatePath("/biometrics");
      revalidatePath("/dashboard/admin");
      return { success: true, data: created };
    } catch (dbErr) {
      // Rollback Supabase Auth user if PostgreSQL transaction fails
      try {
        const { error: rollbackErr } = await adminSupabase.auth.admin.deleteUser(
          createdAuth.user.id
        );
        if (rollbackErr) {
          console.error("CRITICAL: Failed to rollback Supabase Auth user:", {
            supabaseAuthId: createdAuth.user.id,
            rollbackErr,
          });
        }
      } catch (rollbackException) {
        console.error("CRITICAL: Exception rolling back Supabase Auth user:", {
          supabaseAuthId: createdAuth.user.id,
          rollbackException,
        });
      }
      console.error("Student DB transaction failed; auth user rollback attempted:", dbErr);
      return {
        success: false,
        error:
          "Could not save student record. Ensure student ID, email, and roll number in section are unique.",
      };
    }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Unexpected error creating student account." };
  }
}

export async function updateStudentAction(
  formData: FormData
): Promise<ActionResult> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const parsed = updateStudentSchema.safeParse({
      studentId: formData.get("studentId")?.toString() ?? "",
      fullName: formData.get("fullName")?.toString() ?? "",
      guardianName: formData.get("guardianName")?.toString() ?? "",
      guardianPhone: formData.get("guardianPhone")?.toString() ?? "",
      guardianRelationship: formData.get("guardianRelationship")?.toString() ?? "",
      phone: formData.get("phone")?.toString() ?? "",
      dateOfBirth: formData.get("dateOfBirth")?.toString() ?? "",
      alternativeAttendanceOnly:
        formData.get("alternativeAttendanceOnly") === "true" ||
        formData.get("alternativeAttendanceOnly") === "on",
      isActive: formData.get("isActive") !== "false",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid student update payload." };
    }

    const existing = await db.query.students.findFirst({
      where: eq(students.id, parsed.data.studentId),
    });

    if (!existing) {
      return { success: false, error: "Student record not found." };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          fullName: parsed.data.fullName,
          status: parsed.data.isActive ? "active" : "inactive",
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.userId));

      await tx
        .update(students)
        .set({
          guardianName: parsed.data.guardianName || null,
          guardianPhone: parsed.data.guardianPhone || null,
          guardianRelationship: parsed.data.guardianRelationship || null,
          alternativeAttendanceOnly: parsed.data.alternativeAttendanceOnly,
          isActive: parsed.data.isActive,
          updatedAt: new Date(),
        })
        .where(eq(students.id, existing.id));

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: parsed.data.isActive ? "STUDENT_UPDATED" : "STUDENT_DEACTIVATED",
        entityType: "student",
        entityId: existing.id,
      });
    });

    revalidatePath("/students");
    revalidatePath(`/students/${existing.id}`);
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not update student record." };
  }
}

/**
 * Promotes or transfers a student to a new class/section/session while preserving
 * all historical enrollments and attendance records intact.
 */
export async function transferOrPromoteStudentAction(
  formData: FormData
): Promise<ActionResult> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const parsed = transferStudentSchema.safeParse({
      studentId: formData.get("studentId")?.toString() ?? "",
      targetAcademicSessionId: formData.get("targetAcademicSessionId")?.toString() ?? "",
      targetClassId: formData.get("targetClassId")?.toString() ?? "",
      targetSectionId: formData.get("targetSectionId")?.toString() ?? "",
      newRollNumber: formData.get("newRollNumber")?.toString() ?? "",
      transitionType: formData.get("transitionType")?.toString() ?? "transferred",
      remarks: formData.get("remarks")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid transfer/promotion payload." };
    }

    const todayIso = getSchoolDateISO();
    const d = parsed.data;

    // Verify student exists and target section is active & belongs to target class + session
    const [existingStudent, validTarget] = await Promise.all([
      db.query.students.findFirst({
        where: eq(students.id, d.studentId),
        columns: { id: true },
      }),
      db
        .select({ sectionId: sections.id })
        .from(sections)
        .innerJoin(classes, eq(sections.classId, classes.id))
        .where(
          and(
            eq(sections.id, d.targetSectionId),
            eq(sections.classId, d.targetClassId),
            eq(classes.academicSessionId, d.targetAcademicSessionId),
            eq(sections.isActive, true)
          )
        )
        .limit(1),
    ]);

    if (!existingStudent) {
      return { success: false, error: "Student record not found." };
    }
    if (validTarget.length === 0) {
      return {
        success: false,
        error: "Target section must be active and belong to the selected class and academic session.",
      };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(studentEnrollments)
        .set({
          status: d.transitionType,
          effectiveTo: todayIso,
          remarks: d.remarks || null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(studentEnrollments.studentId, d.studentId),
            eq(studentEnrollments.status, "active")
          )
        );

      await tx.insert(studentEnrollments).values({
        studentId: d.studentId,
        academicSessionId: d.targetAcademicSessionId,
        classId: d.targetClassId,
        sectionId: d.targetSectionId,
        rollNumber: d.newRollNumber,
        status: "active",
        effectiveFrom: todayIso,
        remarks: d.remarks || null,
      });

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action:
          d.transitionType === "promoted" ? "STUDENT_PROMOTED" : "STUDENT_TRANSFERRED",
        entityType: "student",
        entityId: d.studentId,
        details: {
          targetAcademicSessionId: d.targetAcademicSessionId,
          targetClassId: d.targetClassId,
          targetSectionId: d.targetSectionId,
          newRollNumber: d.newRollNumber,
        },
      });
    });

    revalidatePath("/students");
    revalidatePath(`/students/${d.studentId}`);
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: "Could not complete transfer/promotion. Ensure roll number is available.",
    };
  }
}
