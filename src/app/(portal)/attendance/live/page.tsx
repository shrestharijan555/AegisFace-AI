import Link from "next/link";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { ScanFace } from "lucide-react";
import { db } from "@/db";
import {
  attendanceRecords,
  attendanceSessions,
  classes,
  sections,
  studentEnrollments,
  students,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getTeacherAssignedSectionIds, requireRole } from "@/lib/auth/session";
import { checkFaceServiceHealth } from "@/lib/face-client/client";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import { LiveAttendanceScanner } from "@/components/attendance/live-scanner";
import { Button } from "@/components/ui/button";

export default async function LiveAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ sessionId?: string }>;
}) {
  const { appUser } = await requireRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);
  const params = await searchParams;
  const isAdmin = appUser.role === USER_ROLES.ADMIN;
  const assignedSectionIds = isAdmin
    ? null
    : await getTeacherAssignedSectionIds(appUser.id);

  const [health, openSessions] = await Promise.all([
    checkFaceServiceHealth(),
    isAdmin || (assignedSectionIds && assignedSectionIds.length > 0)
      ? db
          .select({
            id: attendanceSessions.id,
            academicSessionId: attendanceSessions.academicSessionId,
            classId: attendanceSessions.classId,
            sectionId: attendanceSessions.sectionId,
            sessionDate: attendanceSessions.sessionDate,
            lateCutoffTime: attendanceSessions.lateCutoffTime,
            className: classes.name,
            sectionName: sections.name,
          })
          .from(attendanceSessions)
          .innerJoin(classes, eq(attendanceSessions.classId, classes.id))
          .innerJoin(sections, eq(attendanceSessions.sectionId, sections.id))
          .where(
            and(
              eq(attendanceSessions.status, "open"),
              !isAdmin && assignedSectionIds
                ? inArray(attendanceSessions.sectionId, assignedSectionIds)
                : undefined
            )
          )
          .orderBy(desc(attendanceSessions.sessionDate))
      : Promise.resolve([]),
  ]);

  // Load section roster + today's marked status for open sessions so teachers see unmarked students inline
  const openSectionIds = Array.from(new Set(openSessions.map((s) => s.sectionId)));
  const openDates = Array.from(new Set(openSessions.map((s) => s.sessionDate)));

  const [rosterRows, markedRows] =
    openSectionIds.length > 0
      ? await Promise.all([
          db
            .select({
              sectionId: studentEnrollments.sectionId,
              userId: users.id,
              fullName: users.fullName,
              studentCode: students.studentCode,
              rollNumber: studentEnrollments.rollNumber,
              alternativeAttendanceOnly: students.alternativeAttendanceOnly,
            })
            .from(studentEnrollments)
            .innerJoin(students, eq(studentEnrollments.studentId, students.id))
            .innerJoin(users, eq(students.userId, users.id))
            .where(
              and(
                inArray(studentEnrollments.sectionId, openSectionIds),
                eq(studentEnrollments.status, "active"),
                eq(students.isActive, true)
              )
            )
            .orderBy(asc(studentEnrollments.rollNumber)),
          db
            .select({
              sectionId: attendanceRecords.sectionId,
              attendanceDate: attendanceRecords.attendanceDate,
              subjectUserId: attendanceRecords.subjectUserId,
              status: attendanceRecords.status,
            })
            .from(attendanceRecords)
            .where(
              and(
                inArray(attendanceRecords.sectionId, openSectionIds),
                inArray(attendanceRecords.attendanceDate, openDates)
              )
            ),
        ])
      : [[], []];

  const sessionsWithRoster = openSessions.map((s) => {
    const markedMap = new Map(
      markedRows
        .filter((m) => m.sectionId === s.sectionId && m.attendanceDate === s.sessionDate)
        .map((m) => [m.subjectUserId, m.status])
    );

    const studentsInSection = rosterRows
      .filter((r) => r.sectionId === s.sectionId)
      .map((r) => ({
        userId: r.userId,
        fullName: r.fullName,
        studentCode: r.studentCode,
        rollNumber: r.rollNumber,
        alternativeAttendanceOnly: r.alternativeAttendanceOnly,
        markedStatus: markedMap.get(r.userId) ?? null,
      }));

    return {
      id: s.id,
      label: `${s.className} — Section ${s.sectionName}`,
      sessionDate: s.sessionDate,
      lateCutoffTime: s.lateCutoffTime,
      roster: studentsInSection,
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Live Attendance Camera"
        description="Scan students in real time, verify matches, review unmarked students, and close the session"
        breadcrumbs={[
          { label: "Dashboard", href: `/dashboard/${appUser.role}` },
          { label: "Attendance", href: "/attendance" },
          { label: "Live Camera" },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/requests">
              <Button size="sm" variant="ghost">
                Review Requests
              </Button>
            </Link>
            <Link href="/attendance">
              <Button size="sm" variant="outline">
                Manual Roll Call
              </Button>
            </Link>
          </div>
        }
      />

      {sessionsWithRoster.length === 0 ? (
        <EmptyState
          icon={<ScanFace className="size-5" />}
          title="No open attendance sessions"
          description="Open an attendance session on the Attendance page before starting the live camera."
          action={
            <Link href="/attendance">
              <Button size="sm">Open Attendance Session</Button>
            </Link>
          }
        />
      ) : (
        <LiveAttendanceScanner
          sessions={sessionsWithRoster}
          initialSessionId={params.sessionId}
          serviceAvailable={health.available}
        />
      )}
    </div>
  );
}
