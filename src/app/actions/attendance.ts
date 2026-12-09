"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  attendanceCorrections,
  attendanceRecords,
  attendanceSchedules,
  attendanceSessions,
  classes,
  notifications,
  sections,
  studentEnrollments,
  students,
  systemSettings,
  teacherAssignments,
  teachers,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { siteConfig } from "@/config/site";
import {
  assertRole,
  assertSectionAccess,
  AuthorizationError,
} from "@/lib/auth/session";
import {
  calculateDurationMinutes,
  generateAttendanceCode,
} from "@/lib/attendance/engine";
import {
  checkOutSchema,
  closeSessionSchema,
  createScheduleSchema,
  manualAttendanceSchema,
  openSessionSchema,
  updateCutoffSettingSchema,
} from "@/lib/attendance/validation";
import { logAudit } from "@/lib/audit/logger";
import type { ActionResult } from "@/types";

async function resolveDefaultLateCutoff(): Promise<string> {
  try {
    const setting = await db.query.systemSettings.findFirst({
      where: eq(systemSettings.key, "default_late_cutoff_time"),
    });
    if (typeof setting?.value === "string" && /^\d{2}:\d{2}$/.test(setting.value)) {
      return setting.value;
    }
  } catch {
    // Fallback to configured site default
  }
  return siteConfig.defaultLateCutoff;
}

export async function updateDefaultCutoffSettingAction(
  formData: FormData
): Promise<ActionResult<{ cutoff: string }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);
    const parsed = updateCutoffSettingSchema.safeParse({
      defaultLateCutoff: formData.get("defaultLateCutoff")?.toString().trim() ?? "",
    });
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.flatten().fieldErrors.defaultLateCutoff?.[0] ?? "Invalid cutoff time.",
      };
    }

    await db.transaction(async (tx) => {
      await tx
        .insert(systemSettings)
        .values({
          key: "default_late_cutoff_time",
          value: parsed.data.defaultLateCutoff,
          description: "Default Nepal time (HH:MM) cutoff separating present and late arrivals.",
          updatedByUserId: session.appUser.id,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: systemSettings.key,
          set: {
            value: parsed.data.defaultLateCutoff,
            updatedByUserId: session.appUser.id,
            updatedAt: new Date(),
          },
        });

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "SETTING_LATE_CUTOFF_UPDATED",
        entityType: "system_setting",
        entityId: "default_late_cutoff_time",
        details: { defaultLateCutoff: parsed.data.defaultLateCutoff },
      });
    });

    revalidatePath("/settings");
    revalidatePath("/attendance");
    return { success: true, data: { cutoff: parsed.data.defaultLateCutoff } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not save late cutoff setting." };
  }
}

export async function createAttendanceScheduleAction(
  formData: FormData
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN]);
    const parsed = createScheduleSchema.safeParse({
      academicSessionId: formData.get("academicSessionId")?.toString() ?? "",
      classId: formData.get("classId")?.toString() ?? "",
      name: formData.get("name")?.toString() ?? "",
      startTime: formData.get("startTime")?.toString() ?? "09:00",
      lateCutoffTime: formData.get("lateCutoffTime")?.toString() ?? "09:15",
      endTime: formData.get("endTime")?.toString() ?? "16:00",
      isDefault: formData.get("isDefault") === "true" || formData.get("isDefault") === "on",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid attendance schedule." };
    }

    const d = parsed.data;
    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(attendanceSchedules)
        .values({
          academicSessionId: d.academicSessionId,
          classId: d.classId || null,
          name: d.name,
          startTime: d.startTime,
          lateCutoffTime: d.lateCutoffTime,
          endTime: d.endTime,
          isDefault: d.isDefault,
          isActive: true,
        })
        .returning({ id: attendanceSchedules.id });

      if (!created) throw new Error("Schedule creation failed.");

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "ATTENDANCE_SCHEDULE_CREATED",
        entityType: "attendance_schedule",
        entityId: created.id,
        details: { name: d.name, lateCutoffTime: d.lateCutoffTime },
      });

      return created.id;
    });

    revalidatePath("/settings");
    revalidatePath("/attendance");
    return { success: true, data: { id: createdId } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not create attendance schedule." };
  }
}

export async function openAttendanceSessionAction(
  formData: FormData
): Promise<ActionResult<{ sessionId: string }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);

    const parsed = openSessionSchema.safeParse({
      academicSessionId: formData.get("academicSessionId")?.toString() ?? "",
      classId: formData.get("classId")?.toString() ?? "",
      sectionId: formData.get("sectionId")?.toString() ?? "",
      sessionDate: formData.get("sessionDate")?.toString() ?? "",
      lateCutoffTime: formData.get("lateCutoffTime")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid session details." };
    }

    const d = parsed.data;
    await assertSectionAccess(session, d.sectionId);

    // Verify section is active and belongs to the specified class and academic session
    const validSectionHierarchy = await db
      .select({ sectionId: sections.id })
      .from(sections)
      .innerJoin(classes, eq(sections.classId, classes.id))
      .where(
        and(
          eq(sections.id, d.sectionId),
          eq(sections.classId, d.classId),
          eq(classes.academicSessionId, d.academicSessionId),
          eq(sections.isActive, true)
        )
      )
      .limit(1);

    if (validSectionHierarchy.length === 0) {
      return {
        success: false,
        error: "Selected section must be active and belong to the chosen class and academic session.",
      };
    }

    // Prevent duplicate daily session for the same (sessionDate, classId, sectionId)
    const existing = await db.query.attendanceSessions.findFirst({
      where: and(
        eq(attendanceSessions.sessionDate, d.sessionDate),
        eq(attendanceSessions.classId, d.classId),
        eq(attendanceSessions.sectionId, d.sectionId)
      ),
    });

    if (existing) {
      return {
        success: false,
        error:
          existing.status === "open"
            ? "An attendance session is already open for this section and date."
            : "An attendance session for this section and date is already closed.",
      };
    }

    // Resolve class-specific schedule if available, else default cutoff setting
    const classSchedule = await db.query.attendanceSchedules.findFirst({
      where: and(
        eq(attendanceSchedules.academicSessionId, d.academicSessionId),
        eq(attendanceSchedules.classId, d.classId),
        eq(attendanceSchedules.isActive, true)
      ),
    });

    const effectiveCutoff =
      d.lateCutoffTime ||
      classSchedule?.lateCutoffTime ||
      (await resolveDefaultLateCutoff());

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(attendanceSessions)
        .values({
          academicSessionId: d.academicSessionId,
          classId: d.classId,
          sectionId: d.sectionId,
          scheduleId: classSchedule?.id ?? null,
          sessionDate: d.sessionDate,
          status: "open",
          lateCutoffTime: effectiveCutoff,
          openedByUserId: session.appUser.id,
          openedAt: new Date(),
        })
        .returning({ id: attendanceSessions.id });

      if (!created) throw new Error("Failed to open attendance session.");

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "ATTENDANCE_SESSION_OPENED",
        entityType: "attendance_session",
        entityId: created.id,
        details: {
          sessionDate: d.sessionDate,
          classId: d.classId,
          sectionId: d.sectionId,
          lateCutoffTime: effectiveCutoff,
        },
      });

      // Notify active teachers assigned to this section (excluding actor)
      const [assignedTeachers, classTeacherRows] = await Promise.all([
        tx
          .select({ userId: teachers.userId })
          .from(teacherAssignments)
          .innerJoin(teachers, eq(teacherAssignments.teacherId, teachers.id))
          .where(
            and(
              eq(teacherAssignments.sectionId, d.sectionId),
              eq(teacherAssignments.isActive, true),
              eq(teachers.isActive, true)
            )
          ),
        tx
          .select({ userId: teachers.userId })
          .from(sections)
          .innerJoin(teachers, eq(sections.classTeacherId, teachers.id))
          .where(and(eq(sections.id, d.sectionId), eq(teachers.isActive, true))),
      ]);
      const recipientIds = new Set<string>();
      for (const t of [...assignedTeachers, ...classTeacherRows]) {
        if (t.userId !== session.appUser.id) recipientIds.add(t.userId);
      }
      if (recipientIds.size > 0) {
        await tx.insert(notifications).values(
          Array.from(recipientIds).map((recipientUserId) => ({
            recipientUserId,
            type: "announcement" as const,
            title: "Attendance Session Opened",
            message: `An attendance session for ${d.sessionDate} (cutoff ${effectiveCutoff} NPT) is now open.`,
            linkUrl: `/attendance/live?sessionId=${created.id}`,
            createdByUserId: session.appUser.id,
          }))
        );
      }

      return created.id;
    });

    revalidatePath("/attendance");
    revalidatePath("/attendance/live");
    return { success: true, data: { sessionId: createdId } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: "Could not open attendance session. Ensure no duplicate session exists.",
    };
  }
}

export async function closeAttendanceSessionAction(
  attendanceSessionId: string
): Promise<ActionResult<{ autoMarkedAbsent: number }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);

    const parsed = closeSessionSchema.safeParse({ attendanceSessionId });
    if (!parsed.success) {
      return { success: false, error: "Invalid attendance session ID." };
    }

    const attSession = await db.query.attendanceSessions.findFirst({
      where: eq(attendanceSessions.id, parsed.data.attendanceSessionId),
    });

    if (!attSession) {
      return { success: false, error: "Attendance session not found." };
    }

    await assertSectionAccess(session, attSession.sectionId);

    if (attSession.status === "closed") {
      return { success: false, error: "Attendance session is already closed." };
    }

    const autoMarkedAbsent = await db.transaction(async (tx) => {
      // Conditionally close the session first to prevent concurrent double-close races
      const [closed] = await tx
        .update(attendanceSessions)
        .set({
          status: "closed",
          closedByUserId: session.appUser.id,
          closedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(attendanceSessions.id, attSession.id),
            eq(attendanceSessions.status, "open")
          )
        )
        .returning({ id: attendanceSessions.id });

      if (!closed) {
        throw new Error("Attendance session was already closed concurrently.");
      }

      // Active enrolled students in this section & academic session
      const enrolledStudents = await tx
        .select({
          userId: students.userId,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .where(
          and(
            eq(studentEnrollments.academicSessionId, attSession.academicSessionId),
            eq(studentEnrollments.classId, attSession.classId),
            eq(studentEnrollments.sectionId, attSession.sectionId),
            eq(studentEnrollments.status, "active"),
            eq(students.isActive, true)
          )
        );

      const existingRecords = await tx
        .select({
          subjectUserId: attendanceRecords.subjectUserId,
        })
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.academicSessionId, attSession.academicSessionId),
            eq(attendanceRecords.attendanceDate, attSession.sessionDate)
          )
        );

      const markedSet = new Set(existingRecords.map((r) => r.subjectUserId));
      const unmarked = enrolledStudents.filter((s) => !markedSet.has(s.userId));

      let insertedCount = 0;
      if (unmarked.length > 0) {
        const inserted = await tx
          .insert(attendanceRecords)
          .values(
            unmarked.map((s) => ({
              attendanceCode: generateAttendanceCode(attSession.sessionDate, s.userId),
              subjectUserId: s.userId,
              subjectType: "student" as const,
              academicSessionId: attSession.academicSessionId,
              classId: attSession.classId,
              sectionId: attSession.sectionId,
              attendanceSessionId: attSession.id,
              attendanceDate: attSession.sessionDate,
              status: "absent" as const,
              verificationMethod: "session_close_auto" as const,
              markedByUserId: session.appUser.id,
              remarks: "Automatically marked absent on authorized session closure.",
            }))
          )
          .onConflictDoNothing()
          .returning({ id: attendanceRecords.id });
        insertedCount = inserted.length;
      }

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "ATTENDANCE_SESSION_CLOSED",
        entityType: "attendance_session",
        entityId: attSession.id,
        details: {
          sessionDate: attSession.sessionDate,
          autoMarkedAbsent: insertedCount,
        },
      });

      // Notify assigned/class teachers about session closure (excluding actor)
      const [assignedTeachers, classTeacherRows] = await Promise.all([
        tx
          .select({ userId: teachers.userId })
          .from(teacherAssignments)
          .innerJoin(teachers, eq(teacherAssignments.teacherId, teachers.id))
          .where(
            and(
              eq(teacherAssignments.sectionId, attSession.sectionId),
              eq(teacherAssignments.isActive, true),
              eq(teachers.isActive, true)
            )
          ),
        tx
          .select({ userId: teachers.userId })
          .from(sections)
          .innerJoin(teachers, eq(sections.classTeacherId, teachers.id))
          .where(and(eq(sections.id, attSession.sectionId), eq(teachers.isActive, true))),
      ]);
      const closeRecipients = new Set<string>();
      for (const t of [...assignedTeachers, ...classTeacherRows]) {
        if (t.userId !== session.appUser.id) closeRecipients.add(t.userId);
      }
      if (closeRecipients.size > 0) {
        await tx.insert(notifications).values(
          Array.from(closeRecipients).map((recipientUserId) => ({
            recipientUserId,
            type: "announcement" as const,
            title: "Attendance Session Closed",
            message: `Attendance session for ${attSession.sessionDate} was closed (${insertedCount} unmarked student(s) recorded absent).`,
            linkUrl: "/attendance",
            createdByUserId: session.appUser.id,
          }))
        );
      }

      return insertedCount;
    });

    revalidatePath("/attendance");
    revalidatePath("/attendance/live");
    revalidatePath("/dashboard");
    return { success: true, data: { autoMarkedAbsent } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: error instanceof Error ? error.message : "Could not close attendance session.",
    };
  }
}

export async function markManualAttendanceAction(
  formData: FormData
): Promise<ActionResult<{ recordId: string; isCorrection: boolean }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);

    const parsed = manualAttendanceSchema.safeParse({
      attendanceSessionId: formData.get("attendanceSessionId")?.toString() ?? "",
      studentUserId: formData.get("studentUserId")?.toString() ?? "",
      status: formData.get("status")?.toString() ?? "",
      remarks: formData.get("remarks")?.toString() ?? "",
      correctionReason: formData.get("correctionReason")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid attendance input." };
    }

    const d = parsed.data;

    const attSession = await db.query.attendanceSessions.findFirst({
      where: eq(attendanceSessions.id, d.attendanceSessionId),
    });
    if (!attSession) {
      return { success: false, error: "Attendance session not found." };
    }

    await assertSectionAccess(session, attSession.sectionId);

    // Ensure student is actively enrolled in this section
    const [enrollment] = await db
      .select({ studentId: students.id })
      .from(studentEnrollments)
      .innerJoin(students, eq(studentEnrollments.studentId, students.id))
      .where(
        and(
          eq(students.userId, d.studentUserId),
          eq(studentEnrollments.academicSessionId, attSession.academicSessionId),
          eq(studentEnrollments.classId, attSession.classId),
          eq(studentEnrollments.sectionId, attSession.sectionId),
          eq(studentEnrollments.status, "active"),
          eq(students.isActive, true)
        )
      )
      .limit(1);

    if (!enrollment) {
      return {
        success: false,
        error: "Student is not actively enrolled in this class section.",
      };
    }

    const existing = await db.query.attendanceRecords.findFirst({
      where: and(
        eq(attendanceRecords.subjectUserId, d.studentUserId),
        eq(attendanceRecords.attendanceDate, attSession.sessionDate),
        eq(attendanceRecords.academicSessionId, attSession.academicSessionId)
      ),
    });

    if (!existing && attSession.status === "closed") {
      return {
        success: false,
        error:
          "Cannot record a new check-in on a closed session. Use a correction with a mandatory reason on an existing record.",
      };
    }

    const effectiveReason = d.correctionReason || d.remarks || "";
    if (existing && !effectiveReason) {
      return {
        success: false,
        error: "A mandatory correction reason is required when modifying existing attendance.",
      };
    }

    const rawVerificationMethod = formData.get("verificationMethod")?.toString();
    const verificationMethod =
      rawVerificationMethod === "face_manual_verified"
        ? ("face_manual_verified" as const)
        : ("manual_entry" as const);

    const now = new Date();
    const result = await db.transaction(async (tx) => {
      if (!existing) {
        const [inserted] = await tx
          .insert(attendanceRecords)
          .values({
            attendanceCode: generateAttendanceCode(attSession.sessionDate, d.studentUserId),
            subjectUserId: d.studentUserId,
            subjectType: "student",
            academicSessionId: attSession.academicSessionId,
            classId: attSession.classId,
            sectionId: attSession.sectionId,
            attendanceSessionId: attSession.id,
            attendanceDate: attSession.sessionDate,
            status: d.status,
            verificationMethod,
            checkInTime: d.status === "present" || d.status === "late" ? now : null,
            markedByUserId: session.appUser.id,
            remarks: d.remarks || null,
          })
          .returning({ id: attendanceRecords.id });

        if (!inserted) throw new Error("Failed to insert attendance record.");

        await tx.insert(notifications).values({
          recipientUserId: d.studentUserId,
          type: "attendance_marked",
          title: `Attendance Recorded (${d.status.toUpperCase()})`,
          message: `Your attendance for ${attSession.sessionDate} was marked as ${d.status}.`,
          linkUrl: "/attendance",
          createdByUserId: session.appUser.id,
        });

        await logAudit(tx, {
          actorUserId: session.appUser.id,
          actorRole: session.appUser.role,
          action: "ATTENDANCE_MANUAL_MARKED",
          entityType: "attendance_record",
          entityId: inserted.id,
          details: {
            studentUserId: d.studentUserId,
            status: d.status,
            sessionDate: attSession.sessionDate,
          },
        });

        return { recordId: inserted.id, isCorrection: false };
      }

      const newCheckIn =
        existing.checkInTime ??
        (d.status === "present" || d.status === "late" ? now : null);

      await tx
        .update(attendanceRecords)
        .set({
          status: d.status,
          verificationMethod: "manual_corrected",
          checkInTime: newCheckIn,
          markedByUserId: session.appUser.id,
          remarks: effectiveReason,
          updatedAt: now,
        })
        .where(eq(attendanceRecords.id, existing.id));

      await tx.insert(attendanceCorrections).values({
        attendanceRecordId: existing.id,
        previousStatus: existing.status,
        newStatus: d.status,
        previousCheckInTime: existing.checkInTime,
        newCheckInTime: newCheckIn,
        previousCheckOutTime: existing.checkOutTime,
        newCheckOutTime: existing.checkOutTime,
        reason: effectiveReason,
        correctedByUserId: session.appUser.id,
      });

      await tx.insert(notifications).values({
        recipientUserId: d.studentUserId,
        type: "attendance_corrected",
        title: "Attendance Record Updated",
        message: `Your attendance for ${attSession.sessionDate} was updated from ${existing.status} to ${d.status}. Reason: ${effectiveReason}`,
        linkUrl: "/attendance",
        createdByUserId: session.appUser.id,
      });

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "ATTENDANCE_MANUAL_CORRECTED",
        entityType: "attendance_record",
        entityId: existing.id,
        details: {
          previousStatus: existing.status,
          newStatus: d.status,
          reason: effectiveReason,
        },
      });

      return { recordId: existing.id, isCorrection: true };
    });

    revalidatePath("/attendance");
    revalidatePath("/attendance/live");
    revalidatePath("/dashboard");
    return { success: true, data: result };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return { success: false, error: "Could not save attendance record." };
  }
}

export async function recordCheckOutAction(
  attendanceRecordId: string
): Promise<ActionResult<{ durationMinutes: number }>> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);

    const parsed = checkOutSchema.safeParse({ attendanceRecordId });
    if (!parsed.success) {
      return { success: false, error: "Invalid attendance record ID." };
    }

    const record = await db.query.attendanceRecords.findFirst({
      where: eq(attendanceRecords.id, parsed.data.attendanceRecordId),
    });
    if (!record) {
      return { success: false, error: "Attendance record not found." };
    }

    if (session.appUser.role === USER_ROLES.TEACHER && record.subjectType !== "student") {
      return { success: false, error: "Teachers may only record check-out for students." };
    }

    if (record.sectionId) {
      await assertSectionAccess(session, record.sectionId);
    } else if (session.appUser.role !== USER_ROLES.ADMIN) {
      return { success: false, error: "Unauthorized attendance check-out." };
    }

    if (record.status !== "present" && record.status !== "late") {
      return {
        success: false,
        error: "Check-out is only allowed for Present or Late records.",
      };
    }

    if (!record.checkInTime) {
      return { success: false, error: "Cannot check out without an existing check-in time." };
    }

    if (record.checkOutTime) {
      return { success: false, error: "Student has already checked out." };
    }

    const now = new Date();
    const durationMinutes = calculateDurationMinutes(record.checkInTime, now);

    // Atomic conditional UPDATE to prevent concurrent double check-out
    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .update(attendanceRecords)
        .set({
          checkOutTime: now,
          durationMinutes,
          checkOutByUserId: session.appUser.id,
          updatedAt: now,
        })
        .where(
          and(
            eq(attendanceRecords.id, record.id),
            isNull(attendanceRecords.checkOutTime)
          )
        )
        .returning({ id: attendanceRecords.id });

      if (rows.length === 0) {
        return false;
      }

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "ATTENDANCE_CHECK_OUT",
        entityType: "attendance_record",
        entityId: record.id,
        details: { durationMinutes },
      });

      return true;
    });

    if (!updated) {
      return {
        success: false,
        error: "Check-out was already recorded by another concurrent request.",
      };
    }

    revalidatePath("/attendance");
    revalidatePath("/attendance/live");
    return { success: true, data: { durationMinutes } };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: error instanceof Error ? error.message : "Could not record check-out.",
    };
  }
}
