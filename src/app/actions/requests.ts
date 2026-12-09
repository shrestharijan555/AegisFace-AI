"use server";

import { revalidatePath } from "next/cache";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  academicSessions,
  attendanceCorrections,
  attendanceRecords,
  attendanceRequests,
  notifications,
  sections,
  studentEnrollments,
  students,
  teacherAssignments,
  teachers,
  users,
} from "@/db/schema";
import { canReviewAttendanceRequest, USER_ROLES } from "@/config/roles";
import {
  assertRole,
  assertSectionAccess,
  AuthorizationError,
  getAppUser,
} from "@/lib/auth/session";
import { generateAttendanceCode } from "@/lib/attendance/engine";
import { logAudit } from "@/lib/audit/logger";
import type { ActionResult } from "@/types";

const submitRequestSchema = z.object({
  attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
  requestedStatus: z.enum(["present", "late", "excused"]),
  reason: z
    .string()
    .trim()
    .min(10, "Please provide a clear reason (at least 10 characters).")
    .max(1000),
});

const reviewRequestSchema = z.object({
  requestId: z.string().uuid("Invalid request ID."),
  decision: z.enum(["approved", "rejected"]),
  reviewerComments: z
    .string()
    .trim()
    .min(3, "Please provide reviewer comments.")
    .max(1000),
});

export async function submitAttendanceRequestAction(
  formData: FormData
): Promise<ActionResult<{ requestId: string }>> {
  try {
    const session = await getAppUser();
    if (!session) {
      return { success: false, error: "Authentication required." };
    }

    if (
      session.appUser.role !== USER_ROLES.STUDENT &&
      session.appUser.role !== USER_ROLES.TEACHER
    ) {
      return {
        success: false,
        error: "Only Students and Teachers submit attendance correction requests.",
      };
    }

    const parsed = submitRequestSchema.safeParse({
      attendanceDate: formData.get("attendanceDate")?.toString() ?? "",
      requestedStatus: formData.get("requestedStatus")?.toString() ?? "",
      reason: formData.get("reason")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid attendance request." };
    }

    const d = parsed.data;
    const isStudent = session.appUser.role === USER_ROLES.STUDENT;

    // Resolve active academic session and (for students) active class/section
    let academicSessionId: string | null = null;
    let classId: string | null = null;
    let sectionId: string | null = null;

    if (isStudent) {
      const [enrollment] = await db
        .select({
          academicSessionId: studentEnrollments.academicSessionId,
          classId: studentEnrollments.classId,
          sectionId: studentEnrollments.sectionId,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .where(
          and(
            eq(students.userId, session.appUser.id),
            eq(studentEnrollments.status, "active")
          )
        )
        .limit(1);

      if (!enrollment) {
        return {
          success: false,
          error: "You do not have an active class enrollment. Contact the administrator.",
        };
      }
      academicSessionId = enrollment.academicSessionId;
      classId = enrollment.classId;
      sectionId = enrollment.sectionId;
    } else {
      const [currentSess] = await db
        .select({ id: academicSessions.id })
        .from(academicSessions)
        .orderBy(desc(academicSessions.isCurrent), desc(academicSessions.startDate))
        .limit(1);

      if (!currentSess) {
        return {
          success: false,
          error: "No active academic session configured.",
        };
      }
      academicSessionId = currentSess.id;
    }

    // Prevent duplicate pending request on same date
    const existingPending = await db.query.attendanceRequests.findFirst({
      where: and(
        eq(attendanceRequests.subjectUserId, session.appUser.id),
        eq(attendanceRequests.attendanceDate, d.attendanceDate),
        eq(attendanceRequests.status, "pending")
      ),
    });

    if (existingPending) {
      return {
        success: false,
        error: "You already have a pending attendance request for this date.",
      };
    }

    const existingRecord = await db.query.attendanceRecords.findFirst({
      where: and(
        eq(attendanceRecords.subjectUserId, session.appUser.id),
        eq(attendanceRecords.attendanceDate, d.attendanceDate),
        eq(attendanceRecords.academicSessionId, academicSessionId)
      ),
    });

    const requestId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(attendanceRequests)
        .values({
          subjectUserId: session.appUser.id,
          subjectType: isStudent ? "student" : "teacher",
          academicSessionId,
          classId,
          sectionId,
          attendanceRecordId: existingRecord?.id ?? null,
          attendanceDate: d.attendanceDate,
          requestedStatus: d.requestedStatus,
          reason: d.reason,
          status: "pending",
        })
        .returning({ id: attendanceRequests.id });

      if (!created) throw new Error("Failed to create attendance request.");

      // Notify assigned teachers (for student requests) or admins (for teacher requests)
      const recipientIds = new Set<string>();
      if (isStudent && sectionId) {
        const [assignedTeachers, classTeacherRows] = await Promise.all([
          tx
            .select({ userId: teachers.userId })
            .from(teacherAssignments)
            .innerJoin(teachers, eq(teacherAssignments.teacherId, teachers.id))
            .where(
              and(
                eq(teacherAssignments.sectionId, sectionId),
                eq(teacherAssignments.isActive, true),
                eq(teachers.isActive, true)
              )
            ),
          tx
            .select({ userId: teachers.userId })
            .from(sections)
            .innerJoin(teachers, eq(sections.classTeacherId, teachers.id))
            .where(
              and(
                eq(sections.id, sectionId),
                eq(sections.isActive, true),
                eq(teachers.isActive, true)
              )
            ),
        ]);
        for (const t of assignedTeachers) recipientIds.add(t.userId);
        for (const ct of classTeacherRows) recipientIds.add(ct.userId);
      }

      if (recipientIds.size === 0) {
        const admins = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, USER_ROLES.ADMIN), eq(users.status, "active")));
        for (const a of admins) recipientIds.add(a.id);
      }

      for (const recipientUserId of recipientIds) {
        if (recipientUserId === session.appUser.id) continue;
        await tx.insert(notifications).values({
          recipientUserId,
          type: "request_submitted",
          title: "New Attendance Request Submitted",
          message: `${session.appUser.fullName} requested ${d.requestedStatus} status for ${d.attendanceDate}.`,
          linkUrl: "/requests",
          createdByUserId: session.appUser.id,
        });
      }

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "ATTENDANCE_REQUEST_SUBMITTED",
        entityType: "attendance_request",
        entityId: created.id,
        details: {
          attendanceDate: d.attendanceDate,
          requestedStatus: d.requestedStatus,
        },
      });

      return created.id;
    });

    revalidatePath("/requests");
    revalidatePath("/dashboard");
    return { success: true, data: { requestId } };
  } catch {
    return { success: false, error: "Could not submit attendance request." };
  }
}

export async function reviewAttendanceRequestAction(
  formData: FormData
): Promise<ActionResult> {
  try {
    const session = await assertRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);

    const parsed = reviewRequestSchema.safeParse({
      requestId: formData.get("requestId")?.toString() ?? "",
      decision: formData.get("decision")?.toString() ?? "",
      reviewerComments: formData.get("reviewerComments")?.toString() ?? "",
    });

    if (!parsed.success) {
      const msg = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
      return { success: false, error: msg ?? "Invalid review input." };
    }

    const d = parsed.data;
    const reqRow = await db.query.attendanceRequests.findFirst({
      where: eq(attendanceRequests.id, d.requestId),
    });

    if (!reqRow) {
      return { success: false, error: "Attendance request not found." };
    }

    if (reqRow.status !== "pending") {
      return { success: false, error: "This attendance request has already been reviewed." };
    }

    // Strict RBAC + no self-approval check
    if (
      !canReviewAttendanceRequest({
        reviewerRole: session.appUser.role,
        reviewerUserId: session.appUser.id,
        subjectUserId: reqRow.subjectUserId,
        subjectRole: reqRow.subjectType === "teacher" ? USER_ROLES.TEACHER : USER_ROLES.STUDENT,
      })
    ) {
      return {
        success: false,
        error: "You are not authorized to review this attendance request.",
      };
    }

    if (session.appUser.role === USER_ROLES.TEACHER) {
      if (!reqRow.sectionId) {
        return { success: false, error: "Request is outside your assigned sections." };
      }
      await assertSectionAccess(session, reqRow.sectionId);
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      const [updatedReq] = await tx
        .update(attendanceRequests)
        .set({
          status: d.decision,
          reviewerUserId: session.appUser.id,
          reviewerComments: d.reviewerComments,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(attendanceRequests.id, reqRow.id),
            eq(attendanceRequests.status, "pending")
          )
        )
        .returning({ id: attendanceRequests.id });

      if (!updatedReq) {
        throw new Error("Request was already reviewed concurrently.");
      }

      if (d.decision === "approved") {
        const existingRecord = await tx.query.attendanceRecords.findFirst({
          where: and(
            eq(attendanceRecords.subjectUserId, reqRow.subjectUserId),
            eq(attendanceRecords.attendanceDate, reqRow.attendanceDate),
            eq(attendanceRecords.academicSessionId, reqRow.academicSessionId)
          ),
        });

        let recordId: string;
        if (!existingRecord) {
          const [inserted] = await tx
            .insert(attendanceRecords)
            .values({
              attendanceCode: generateAttendanceCode(
                reqRow.attendanceDate,
                reqRow.subjectUserId
              ),
              subjectUserId: reqRow.subjectUserId,
              subjectType: reqRow.subjectType,
              academicSessionId: reqRow.academicSessionId,
              classId: reqRow.classId,
              sectionId: reqRow.sectionId,
              attendanceDate: reqRow.attendanceDate,
              status: reqRow.requestedStatus,
              verificationMethod: "request_approved",
              markedByUserId: session.appUser.id,
              remarks: `Approved request: ${d.reviewerComments}`,
            })
            .returning({ id: attendanceRecords.id });
          if (!inserted) throw new Error("Failed to insert approved attendance record.");
          recordId = inserted.id;
        } else {
          await tx
            .update(attendanceRecords)
            .set({
              status: reqRow.requestedStatus,
              verificationMethod: "request_approved",
              markedByUserId: session.appUser.id,
              remarks: `Approved request: ${d.reviewerComments}`,
              updatedAt: now,
            })
            .where(eq(attendanceRecords.id, existingRecord.id));
          recordId = existingRecord.id;
        }

        await tx.insert(attendanceCorrections).values({
          attendanceRecordId: recordId,
          attendanceRequestId: reqRow.id,
          previousStatus: existingRecord?.status ?? null,
          newStatus: reqRow.requestedStatus,
          previousCheckInTime: existingRecord?.checkInTime ?? null,
          newCheckInTime: existingRecord?.checkInTime ?? null,
          previousCheckOutTime: existingRecord?.checkOutTime ?? null,
          newCheckOutTime: existingRecord?.checkOutTime ?? null,
          reason: `Request approved: ${d.reviewerComments}`,
          correctedByUserId: session.appUser.id,
        });
      }

      await tx.insert(notifications).values({
        recipientUserId: reqRow.subjectUserId,
        type: d.decision === "approved" ? "request_approved" : "request_rejected",
        title: `Attendance Request ${d.decision === "approved" ? "Approved" : "Rejected"}`,
        message: `Your attendance request for ${reqRow.attendanceDate} was ${d.decision}. Comment: ${d.reviewerComments}`,
        linkUrl: "/requests",
        createdByUserId: session.appUser.id,
      });

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action:
          d.decision === "approved"
            ? "ATTENDANCE_REQUEST_APPROVED"
            : "ATTENDANCE_REQUEST_REJECTED",
        entityType: "attendance_request",
        entityId: reqRow.id,
        details: {
          subjectUserId: reqRow.subjectUserId,
          attendanceDate: reqRow.attendanceDate,
          requestedStatus: reqRow.requestedStatus,
          reviewerComments: d.reviewerComments,
        },
      });
    });

    revalidatePath("/requests");
    revalidatePath("/attendance");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { success: false, error: error.message };
    }
    return {
      success: false,
      error: error instanceof Error ? error.message : "Could not process request review.",
    };
  }
}
