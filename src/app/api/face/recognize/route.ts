import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gt, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  attendanceRecords,
  attendanceSessions,
  faceTemplates,
  notifications,
  studentEnrollments,
  students,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { env } from "@/config/env";
import {
  assertRole,
  assertSectionAccess,
  AuthorizationError,
} from "@/lib/auth/session";
import {
  classifyCheckInStatus,
  generateAttendanceCode,
} from "@/lib/attendance/engine";
import { FaceServiceError, recognizeFaceFrame } from "@/lib/face-client/client";
import { logAudit } from "@/lib/audit/logger";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { formatSchoolTime } from "@/lib/utils";

export const maxDuration = 60;

const recognizeBodySchema = z.object({
  attendanceSessionId: z.string().uuid(),
  frameBase64: z.string().min(32).max(4_000_000),
  multiFace: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  try {
    const session = await assertRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);

    const rl = checkRateLimit(`face:recognize:${session.appUser.id}`, 60, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Rate limit exceeded for live recognition." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = recognizeBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid recognition request payload." },
        { status: 400 }
      );
    }

    const attSession = await db.query.attendanceSessions.findFirst({
      where: eq(attendanceSessions.id, parsed.data.attendanceSessionId),
    });
    if (!attSession) {
      return NextResponse.json(
        { error: "Attendance session not found." },
        { status: 404 }
      );
    }

    await assertSectionAccess(session, attSession.sectionId);

    if (attSession.status !== "open") {
      return NextResponse.json(
        { error: "Attendance session is closed. Recognition is disabled." },
        { status: 409 }
      );
    }

    // Load ONLY active enrolled, non-opted-out students in this section with non-expired templates
    const now = new Date();
    const eligibleRows = await db
      .select({
        userId: users.id,
        fullName: users.fullName,
        studentCode: students.studentCode,
        encryptedTemplate: faceTemplates.encryptedTemplate,
        templateHash: faceTemplates.templateHash,
      })
      .from(studentEnrollments)
      .innerJoin(students, eq(studentEnrollments.studentId, students.id))
      .innerJoin(users, eq(students.userId, users.id))
      .innerJoin(faceTemplates, eq(faceTemplates.userId, users.id))
      .where(
        and(
          eq(studentEnrollments.academicSessionId, attSession.academicSessionId),
          eq(studentEnrollments.classId, attSession.classId),
          eq(studentEnrollments.sectionId, attSession.sectionId),
          eq(studentEnrollments.status, "active"),
          eq(students.isActive, true),
          eq(students.alternativeAttendanceOnly, false),
          eq(users.status, "active"),
          gt(faceTemplates.retentionExpiresAt, now)
        )
      );

    if (eligibleRows.length === 0) {
      return NextResponse.json({
        face_count: 0,
        matches: [],
        message: "No enrolled consenting students found in this section.",
      });
    }

    const userMap = new Map(
      eligibleRows.map((r) => [
        r.userId,
        { fullName: r.fullName, studentCode: r.studentCode },
      ])
    );

    const cvResult = await recognizeFaceFrame({
      frameBase64: parsed.data.frameBase64,
      multiFace: parsed.data.multiFace,
      candidates: eligibleRows.map((r) => ({
        user_id: r.userId,
        encrypted_template: r.encryptedTemplate,
        template_hash: r.templateHash,
      })),
    });

    // Keep unattended auto-marking disabled unless explicitly enabled after consented FAR/FRR validation
    const allowUnattendedAutoMark = env.ENABLE_AUTO_FACE_ATTENDANCE === "true";

    // Load existing attendance today for all matched candidate users so UI shows accurate status & time
    const matchedUserIds = Array.from(
      new Set(
        cvResult.matches
          .map((m) => m.user_id)
          .filter((uid): uid is string => Boolean(uid))
      )
    );

    const existingToday =
      matchedUserIds.length > 0
        ? await db
            .select({
              subjectUserId: attendanceRecords.subjectUserId,
              status: attendanceRecords.status,
              checkInTime: attendanceRecords.checkInTime,
            })
            .from(attendanceRecords)
            .where(
              and(
                inArray(attendanceRecords.subjectUserId, matchedUserIds),
                eq(attendanceRecords.attendanceDate, attSession.sessionDate),
                eq(attendanceRecords.academicSessionId, attSession.academicSessionId)
              )
            )
        : [];
    const existingByUser = new Map(
      existingToday.map((r) => [
        r.subjectUserId,
        { status: r.status, checkInTime: r.checkInTime },
      ])
    );

    const enrichedMatches = [];
    for (const m of cvResult.matches) {
      const info = m.user_id ? userMap.get(m.user_id) : undefined;
      const priorRecord = m.user_id ? existingByUser.get(m.user_id) : undefined;
      let attendanceOutcome: "marked" | "already_marked" | "review_required" | "none" =
        "none";
      let recordedStatus: "present" | "late" | "absent" | "excused" | null = null;
      let checkInTimeLabel: string | null = null;

      if (priorRecord && m.user_id) {
        attendanceOutcome = "already_marked";
        recordedStatus = priorRecord.status;
        checkInTimeLabel = priorRecord.checkInTime
          ? formatSchoolTime(priorRecord.checkInTime)
          : null;
      } else if (m.decision === "auto_matched" && m.user_id && allowUnattendedAutoMark) {
        const checkInNow = new Date();
        const status = classifyCheckInStatus(checkInNow, attSession.lateCutoffTime);
        const inserted = await db
          .insert(attendanceRecords)
          .values({
            attendanceCode: generateAttendanceCode(attSession.sessionDate, m.user_id),
            subjectUserId: m.user_id,
            subjectType: "student",
            academicSessionId: attSession.academicSessionId,
            classId: attSession.classId,
            sectionId: attSession.sectionId,
            attendanceSessionId: attSession.id,
            attendanceDate: attSession.sessionDate,
            status,
            verificationMethod: "face_auto",
            checkInTime: checkInNow,
            confidenceScore: m.confidence,
            markedByUserId: session.appUser.id,
          })
          .onConflictDoNothing()
          .returning({ id: attendanceRecords.id });

        if (inserted.length > 0) {
          attendanceOutcome = "marked";
          recordedStatus = status;
          checkInTimeLabel = formatSchoolTime(checkInNow);
          await db.insert(notifications).values({
            recipientUserId: m.user_id,
            type: "attendance_marked",
            title: `Attendance Marked ${status === "late" ? "Late" : "Present"}`,
            message: `Your attendance for ${attSession.sessionDate} was recorded as ${status} at ${checkInTimeLabel} NPT.`,
            linkUrl: "/attendance",
            createdByUserId: session.appUser.id,
          });
          await logAudit(db, {
            actorUserId: session.appUser.id,
            actorRole: session.appUser.role,
            action: "ATTENDANCE_FACE_AUTO_MARKED",
            entityType: "attendance_record",
            entityId: inserted[0]?.id ?? null,
            details: {
              studentUserId: m.user_id,
              confidence: m.confidence,
              status,
            },
          });
        } else {
          attendanceOutcome = "already_marked";
        }
      } else if (
        (m.decision === "needs_verification" ||
          (m.decision === "auto_matched" && !allowUnattendedAutoMark)) &&
        m.user_id
      ) {
        attendanceOutcome = "review_required";
        // Deduplicate verification notifications per session + student
        const notifTitle = `Attendance Verification Needed (${info?.studentCode ?? "Student"})`;
        const existingNotif = await db.query.notifications.findFirst({
          where: and(
            eq(notifications.recipientUserId, session.appUser.id),
            eq(notifications.title, notifTitle),
            eq(notifications.isRead, false)
          ),
          columns: { id: true },
        });
        if (!existingNotif) {
          await db.insert(notifications).values({
            recipientUserId: session.appUser.id,
            type: "announcement",
            title: notifTitle,
            message: `${info?.fullName ?? "A student"} matched on live camera (${attSession.sessionDate}) and awaits your confirmation.`,
            linkUrl: `/attendance/live?sessionId=${attSession.id}`,
            createdByUserId: session.appUser.id,
          });
        }
      }

      enrichedMatches.push({
        bbox: m.bbox,
        decision: m.decision,
        userId: m.user_id,
        fullName: info?.fullName ?? null,
        studentCode: info?.studentCode ?? null,
        confidence: m.confidence,
        margin: m.margin,
        attendanceOutcome,
        recordedStatus,
        checkInTimeLabel,
      });
    }

    return NextResponse.json(
      {
        faceCount: cvResult.face_count,
        message: cvResult.message,
        matches: enrichedMatches,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    if (error instanceof FaceServiceError) {
      return NextResponse.json(
        { error: error.message, errorKind: error.kind },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Live facial recognition is currently unavailable.",
      },
      { status: 503 }
    );
  }
}
