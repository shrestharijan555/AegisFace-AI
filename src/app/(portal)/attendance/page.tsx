import Link from "next/link";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { CalendarCheck, ScanFace, ShieldCheck } from "lucide-react";
import { db } from "@/db";
import {
  academicSessions,
  attendanceRecords,
  attendanceSessions,
  biometricConsents,
  classes,
  sections,
  studentEnrollments,
  students,
  systemSettings,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { siteConfig } from "@/config/site";
import { getTeacherAssignedSectionIds, requireAuthUser } from "@/lib/auth/session";
import { formatSchoolTime, getSchoolDateISO } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import {
  OpenSessionForm,
  SessionRosterTable,
} from "@/components/attendance/attendance-hub-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ sessionId?: string }>;
}) {
  const { appUser } = await requireAuthUser();
  const params = await searchParams;
  const todayIso = getSchoolDateISO();

  // STUDENT VIEW — Personal attendance only
  if (appUser.role === USER_ROLES.STUDENT) {
    const [records, latestConsent] = await Promise.all([
      db
        .select({
          id: attendanceRecords.id,
          attendanceDate: attendanceRecords.attendanceDate,
          status: attendanceRecords.status,
          verificationMethod: attendanceRecords.verificationMethod,
          checkInTime: attendanceRecords.checkInTime,
          checkOutTime: attendanceRecords.checkOutTime,
          durationMinutes: attendanceRecords.durationMinutes,
          remarks: attendanceRecords.remarks,
        })
        .from(attendanceRecords)
        .where(eq(attendanceRecords.subjectUserId, appUser.id))
        .orderBy(desc(attendanceRecords.attendanceDate))
        .limit(60),
      db
        .select({ status: biometricConsents.status })
        .from(biometricConsents)
        .where(eq(biometricConsents.userId, appUser.id))
        .orderBy(desc(biometricConsents.recordedAt))
        .limit(1),
    ]);

    const present = records.filter((r) => r.status === "present").length;
    const late = records.filter((r) => r.status === "late").length;
    const absent = records.filter((r) => r.status === "absent").length;
    const excused = records.filter((r) => r.status === "excused").length;
    const consentStatus = latestConsent[0]?.status ?? "not_recorded";

    return (
      <div className="space-y-6">
        <PageHeader
          title="My Attendance"
          description="Official daily attendance records in Nepal Standard Time (Asia/Kathmandu)"
          breadcrumbs={[
            { label: "Dashboard", href: "/dashboard/student" },
            { label: "My Attendance" },
          ]}
          actions={
            <div className="flex gap-2">
              <Link href="/requests">
                <Button size="sm">Request Attendance Correction</Button>
              </Link>
              <Link href="/biometrics">
                <Button size="sm" variant="outline">
                  <ShieldCheck className="size-4" />
                  Biometric Privacy
                </Button>
              </Link>
            </div>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Present</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{present}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Late</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{late}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Absent</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{absent}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Excused</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{excused}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Biometric Consent</CardDescription>
            </CardHeader>
            <CardContent>
              <Badge variant="outline" className="capitalize">
                {consentStatus.replace("_", " ")}
              </Badge>
              <p className="mt-1 text-[11px] text-zinc-500">
                Manual roll call is always available without penalty.
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Attendance History</CardTitle>
            <CardDescription>
              Showing up to 60 most recent official records
            </CardDescription>
          </CardHeader>
          <CardContent>
            {records.length === 0 ? (
              <EmptyState
                icon={<CalendarCheck className="size-5" />}
                title="No attendance records yet"
                description="Your daily check-in, check-out, and status records will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Date</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 pr-4 font-medium">Check-In</th>
                      <th className="py-2.5 pr-4 font-medium">Check-Out</th>
                      <th className="py-2.5 pr-4 font-medium">Method</th>
                      <th className="py-2.5 font-medium">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {records.map((r) => (
                      <tr key={r.id}>
                        <td className="py-3 pr-4 font-mono text-xs">{r.attendanceDate}</td>
                        <td className="py-3 pr-4">
                          <Badge variant="outline" className="capitalize">
                            {r.status}
                          </Badge>
                        </td>
                        <td className="py-3 pr-4 text-xs">{formatSchoolTime(r.checkInTime)}</td>
                        <td className="py-3 pr-4 text-xs">{formatSchoolTime(r.checkOutTime)}</td>
                        <td className="py-3 pr-4 text-xs text-zinc-500">
                          {r.verificationMethod.replaceAll("_", " ")}
                        </td>
                        <td className="py-3 text-xs text-zinc-500">{r.remarks ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // ADMIN & TEACHER VIEW — Scoped Attendance Operations
  const isAdmin = appUser.role === USER_ROLES.ADMIN;
  const assignedSectionIds = isAdmin
    ? null
    : await getTeacherAssignedSectionIds(appUser.id);

  const settingRow = await db.query.systemSettings.findFirst({
    where: eq(systemSettings.key, "default_late_cutoff_time"),
  });
  const defaultCutoff =
    typeof settingRow?.value === "string"
      ? settingRow.value
      : siteConfig.defaultLateCutoff;

  const sectionOptions =
    isAdmin || (assignedSectionIds && assignedSectionIds.length > 0)
      ? await db
          .select({
            sectionId: sections.id,
            classId: classes.id,
            academicSessionId: classes.academicSessionId,
            className: classes.name,
            sectionName: sections.name,
            sessionName: academicSessions.name,
          })
          .from(sections)
          .innerJoin(classes, eq(sections.classId, classes.id))
          .innerJoin(academicSessions, eq(classes.academicSessionId, academicSessions.id))
          .where(
            and(
              eq(sections.isActive, true),
              eq(classes.isActive, true),
              !isAdmin && assignedSectionIds
                ? inArray(sections.id, assignedSectionIds)
                : undefined
            )
          )
          .orderBy(asc(classes.numericLevel), asc(sections.name))
      : [];

  const recentSessions =
    isAdmin || (assignedSectionIds && assignedSectionIds.length > 0)
      ? await db
          .select({
            id: attendanceSessions.id,
            sessionDate: attendanceSessions.sessionDate,
            status: attendanceSessions.status,
            lateCutoffTime: attendanceSessions.lateCutoffTime,
            classId: attendanceSessions.classId,
            sectionId: attendanceSessions.sectionId,
            academicSessionId: attendanceSessions.academicSessionId,
            className: classes.name,
            sectionName: sections.name,
          })
          .from(attendanceSessions)
          .innerJoin(classes, eq(attendanceSessions.classId, classes.id))
          .innerJoin(sections, eq(attendanceSessions.sectionId, sections.id))
          .where(
            !isAdmin && assignedSectionIds
              ? inArray(attendanceSessions.sectionId, assignedSectionIds)
              : undefined
          )
          .orderBy(desc(attendanceSessions.sessionDate), desc(attendanceSessions.openedAt))
          .limit(20)
      : [];

  const activeSession =
    recentSessions.find((s) => s.id === params.sessionId) ?? recentSessions[0] ?? null;

  let roster: Array<{
    userId: string;
    studentCode: string;
    fullName: string;
    rollNumber: number;
    alternativeAttendanceOnly: boolean;
    recordId: string | null;
    status: "present" | "late" | "absent" | "excused" | null;
    checkInDisplay: string;
    checkOutDisplay: string;
    durationMinutes: number | null;
  }> = [];

  if (activeSession) {
    const [enrolled, dailyRecords] = await Promise.all([
      db
        .select({
          userId: users.id,
          studentCode: students.studentCode,
          fullName: users.fullName,
          rollNumber: studentEnrollments.rollNumber,
          alternativeAttendanceOnly: students.alternativeAttendanceOnly,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .innerJoin(users, eq(students.userId, users.id))
        .where(
          and(
            eq(studentEnrollments.academicSessionId, activeSession.academicSessionId),
            eq(studentEnrollments.classId, activeSession.classId),
            eq(studentEnrollments.sectionId, activeSession.sectionId),
            eq(studentEnrollments.status, "active"),
            eq(students.isActive, true)
          )
        )
        .orderBy(asc(studentEnrollments.rollNumber)),
      db
        .select({
          id: attendanceRecords.id,
          subjectUserId: attendanceRecords.subjectUserId,
          status: attendanceRecords.status,
          checkInTime: attendanceRecords.checkInTime,
          checkOutTime: attendanceRecords.checkOutTime,
          durationMinutes: attendanceRecords.durationMinutes,
        })
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.academicSessionId, activeSession.academicSessionId),
            eq(attendanceRecords.attendanceDate, activeSession.sessionDate)
          )
        ),
    ]);

    const recMap = new Map(dailyRecords.map((r) => [r.subjectUserId, r]));
    roster = enrolled.map((s) => {
      const rec = recMap.get(s.userId);
      return {
        ...s,
        recordId: rec?.id ?? null,
        status: rec?.status ?? null,
        checkInDisplay: formatSchoolTime(rec?.checkInTime),
        checkOutDisplay: formatSchoolTime(rec?.checkOutTime),
        durationMinutes: rec?.durationMinutes ?? null,
      };
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance Operations"
        description="Open daily sessions, perform manual roll call, record check-outs, and close sessions"
        breadcrumbs={[
          { label: "Dashboard", href: `/dashboard/${appUser.role}` },
          { label: "Attendance" },
        ]}
        actions={
          <Link
            href={
              activeSession
                ? `/attendance/live?sessionId=${activeSession.id}`
                : "/attendance/live"
            }
          >
            <Button size="sm">
              <ScanFace className="size-4" />
              Live Facial Attendance
            </Button>
          </Link>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Open Attendance Session</CardTitle>
          <CardDescription>
            Cutoff defaults to {defaultCutoff} Nepal time (Asia/Kathmandu) or class schedule
          </CardDescription>
        </CardHeader>
        <CardContent>
          {sectionOptions.length === 0 ? (
            <EmptyState
              title="No authorized sections available"
              description="Configure classes/sections or assign sections to your teacher account first."
            />
          ) : (
            <OpenSessionForm
              sections={sectionOptions.map((s) => ({
                sectionId: s.sectionId,
                classId: s.classId,
                academicSessionId: s.academicSessionId,
                label: `${s.className} — Section ${s.sectionName} (${s.sessionName})`,
              }))}
              defaultDate={todayIso}
              defaultCutoff={defaultCutoff}
            />
          )}
        </CardContent>
      </Card>

      {recentSessions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Attendance Sessions</CardTitle>
            <CardDescription>Select a session to manage its roster</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {recentSessions.map((s) => (
              <Link key={s.id} href={`/attendance?sessionId=${s.id}`}>
                <Button
                  size="sm"
                  variant={activeSession?.id === s.id ? "default" : "outline"}
                >
                  {s.className}-{s.sectionName} ({s.sessionDate})
                  <Badge variant="secondary" className="ml-1.5 text-[10px] uppercase">
                    {s.status}
                  </Badge>
                </Button>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {activeSession && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">
                {activeSession.className} — Section {activeSession.sectionName} (
                {activeSession.sessionDate})
              </CardTitle>
              <CardDescription>
                Cutoff: {activeSession.lateCutoffTime} NPT • {roster.length} active
                students
              </CardDescription>
            </div>
            <Badge variant={activeSession.status === "open" ? "default" : "outline"}>
              {activeSession.status.toUpperCase()}
            </Badge>
          </CardHeader>
          <CardContent>
            {roster.length === 0 ? (
              <EmptyState
                title="No active students enrolled"
                description="Enroll students into this section to record daily attendance."
              />
            ) : (
              <SessionRosterTable
                attendanceSessionId={activeSession.id}
                sessionStatus={activeSession.status}
                roster={roster}
              />
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
