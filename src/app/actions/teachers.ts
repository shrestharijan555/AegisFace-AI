"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  notifications,
  sections,
  teacherAssignments,
  teachers,
  userProfiles,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { assertRole, AuthorizationError } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createTeacherSchema,
  teacherAssignmentSchema,
} from "@/lib/academics/validation";
import { logAudit } from "@/lib/audit/logger";
import { getSchoolDateISO } from "@/lib/utils";
import type { ActionResult } from "@/types";

export async function createTeacherAction(
  formData: FormData
): Promise<ActionResult<{ teacherId: string }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const parsed = createTeacherSchema.safeParse({
      fullName: formData.get("fullName")?.toString() ?? "",
      email: formData.get("email")?.toString() ?? "",
      password: formData.get("password")?.toString() ?? "",
      employeeCode: formData.get("employeeCode")?.toString() ?? "",
      department: formData.get("department")?.toString() ?? "",
      designation: formData.get("designation")?.toString() ?? "",
      phone: formData.get("phone")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid teacher details." };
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

    // Pre-check uniqueness before creating a Supabase Auth account
    const [existingEmail, existingCode] = await Promise.all([
      db.query.users.findFirst({
        where: eq(users.email, normalizedEmail),
        columns: { id: true },
      }),
      db.query.teachers.findFirst({
        where: eq(teachers.employeeCode, data.employeeCode),
        columns: { id: true },
      }),
    ]);

    if (existingEmail) {
      return { success: false, error: "An account with this email already exists." };
    }
    if (existingCode) {
      return { success: false, error: "This Employee ID is already assigned." };
    }

    const { data: createdAuth, error: authError } =
      await adminSupabase.auth.admin.createUser({
        email: normalizedEmail,
        password: data.password,
        email_confirm: true,
        user_metadata: {
          full_name: data.fullName,
          role: USER_ROLES.TEACHER,
        },
      });

    if (authError || !createdAuth.user) {
      return {
        success: false,
        error: authError?.message ?? "Failed to create teacher authentication account.",
      };
    }

    try {
      const teacherId = await db.transaction(async (tx) => {
        const [appUser] = await tx
          .insert(users)
          .values({
            supabaseAuthId: createdAuth.user.id,
            email: normalizedEmail,
            fullName: data.fullName,
            role: USER_ROLES.TEACHER,
            status: "active",
          })
          .returning({ id: users.id });

        if (!appUser) throw new Error("Failed to insert teacher user.");

        await tx.insert(userProfiles).values({
          userId: appUser.id,
          phone: data.phone || null,
        });

        const [teacherRow] = await tx
          .insert(teachers)
          .values({
            userId: appUser.id,
            employeeCode: data.employeeCode,
            department: data.department || null,
            designation: data.designation || null,
            canRegisterStudents: false,
            joiningDate: getSchoolDateISO(),
            isActive: true,
          })
          .returning({ id: teachers.id });

        if (!teacherRow) throw new Error("Failed to insert teacher record.");

        await tx.insert(notifications).values({
          recipientUserId: appUser.id,
          type: "account_created",
          title: "Teacher Account Provisioned",
          message:
            "Your AegisFace AI teacher account is ready. Once assigned to sections, your classes will appear on your dashboard.",
          linkUrl: "/dashboard/teacher",
          createdByUserId: session.appUser.id,
        });

        await logAudit(tx, {
          actorUserId: session.appUser.id,
          actorRole: session.appUser.role,
          action: "TEACHER_CREATED",
          entityType: "teacher",
          entityId: teacherRow.id,
          details: { employeeCode: data.employeeCode, department: data.department },
        });

        return teacherRow.id;
      });

      revalidatePath("/teachers");
      revalidatePath("/dashboard/admin");
      return { success: true, data: { teacherId } };
    } catch (dbErr) {
      try {
        const { error: rollbackErr } = await adminSupabase.auth.admin.deleteUser(
          createdAuth.user.id
        );
        if (rollbackErr) {
          console.error("CRITICAL: Failed to rollback teacher Supabase Auth user:", {
            supabaseAuthId: createdAuth.user.id,
            rollbackErr,
          });
        }
      } catch (rollbackException) {
        console.error("CRITICAL: Exception rolling back teacher Supabase Auth user:", {
          supabaseAuthId: createdAuth.user.id,
          rollbackException,
        });
      }
      console.error("Teacher DB transaction failed; auth user rollback attempted:", dbErr);
      return {
        success: false,
        error: "Could not save teacher. Ensure email and employee ID are unique.",
      };
    }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Unexpected error creating teacher account." };
  }
}

export async function assignTeacherToSectionAction(
  formData: FormData
): Promise<ActionResult> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const parsed = teacherAssignmentSchema.safeParse({
      teacherId: formData.get("teacherId")?.toString() ?? "",
      sectionId: formData.get("sectionId")?.toString() ?? "",
      subjectName: formData.get("subjectName")?.toString() ?? "",
      isPrimaryClassTeacher:
        formData.get("isPrimaryClassTeacher") === "true" ||
        formData.get("isPrimaryClassTeacher") === "on",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid teacher assignment." };
    }

    const [teacherRow, sectionRow] = await Promise.all([
      db.query.teachers.findFirst({
        where: eq(teachers.id, parsed.data.teacherId),
      }),
      db.query.sections.findFirst({
        where: eq(sections.id, parsed.data.sectionId),
      }),
    ]);
    if (!teacherRow || !teacherRow.isActive) {
      return { success: false, error: "Active teacher record not found." };
    }
    if (!sectionRow || !sectionRow.isActive) {
      return { success: false, error: "Target section must exist and be active." };
    }

    await db.transaction(async (tx) => {
      if (parsed.data.isPrimaryClassTeacher) {
        await tx
          .update(teacherAssignments)
          .set({ isPrimaryClassTeacher: false, updatedAt: new Date() })
          .where(
            and(
              eq(teacherAssignments.sectionId, parsed.data.sectionId),
              eq(teacherAssignments.isPrimaryClassTeacher, true)
            )
          );
      }

      await tx.insert(teacherAssignments).values({
        teacherId: parsed.data.teacherId,
        sectionId: parsed.data.sectionId,
        subjectName: parsed.data.subjectName || null,
        isPrimaryClassTeacher: parsed.data.isPrimaryClassTeacher,
        assignedByUserId: session.appUser.id,
        isActive: true,
      });

      if (parsed.data.isPrimaryClassTeacher) {
        await tx
          .update(sections)
          .set({ classTeacherId: parsed.data.teacherId, updatedAt: new Date() })
          .where(eq(sections.id, parsed.data.sectionId));
      }

      await tx.insert(notifications).values({
        recipientUserId: teacherRow.userId,
        type: "teacher_assigned",
        title: "New Section Assignment",
        message: "You have been assigned to a class section. View your updated classes on the dashboard.",
        linkUrl: "/dashboard/teacher",
        createdByUserId: session.appUser.id,
      });

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "TEACHER_SECTION_ASSIGNED",
        entityType: "teacher_assignment",
        entityId: parsed.data.teacherId,
        details: {
          sectionId: parsed.data.sectionId,
          isPrimaryClassTeacher: parsed.data.isPrimaryClassTeacher,
        },
      });
    });

    revalidatePath("/teachers");
    revalidatePath("/academics/classes");
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: "Could not assign teacher. This teacher may already be actively assigned to this section.",
    };
  }
}

export async function unassignTeacherFromSectionAction(
  assignmentId: string
): Promise<ActionResult> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const existing = await db.query.teacherAssignments.findFirst({
      where: eq(teacherAssignments.id, assignmentId),
    });

    if (!existing) {
      return { success: false, error: "Assignment not found." };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(teacherAssignments)
        .set({
          isActive: false,
          unassignedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(teacherAssignments.id, assignmentId));

      if (existing.isPrimaryClassTeacher) {
        await tx
          .update(sections)
          .set({ classTeacherId: null, updatedAt: new Date() })
          .where(
            and(
              eq(sections.id, existing.sectionId),
              eq(sections.classTeacherId, existing.teacherId)
            )
          );
      }

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "TEACHER_SECTION_UNASSIGNED",
        entityType: "teacher_assignment",
        entityId: assignmentId,
        details: { teacherId: existing.teacherId, sectionId: existing.sectionId },
      });
    });

    revalidatePath("/teachers");
    revalidatePath("/academics/classes");
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not remove teacher assignment." };
  }
}

export async function toggleTeacherStatusAction(
  teacherId: string,
  nextActive: boolean
): Promise<ActionResult> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);

    const existing = await db.query.teachers.findFirst({
      where: eq(teachers.id, teacherId),
    });
    if (!existing) {
      return { success: false, error: "Teacher not found." };
    }

    await db.transaction(async (tx) => {
      await tx
        .update(teachers)
        .set({ isActive: nextActive, updatedAt: new Date() })
        .where(eq(teachers.id, teacherId));

      await tx
        .update(users)
        .set({
          status: nextActive ? "active" : "inactive",
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.userId));

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: nextActive ? "TEACHER_ACTIVATED" : "TEACHER_DEACTIVATED",
        entityType: "teacher",
        entityId: teacherId,
      });
    });

    revalidatePath("/teachers");
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not update teacher status." };
  }
}
