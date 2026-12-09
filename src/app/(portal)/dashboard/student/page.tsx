import Link from "next/link";
import { and, desc, eq, sql } from "drizzle-orm";
import { Bell, CalendarCheck, FileCheck2, GraduationCap } from "lucide-react";
import { db } from "@/db";
import {
  attendanceRecords,
  attendanceRequests,
  classes,
  notifications,
  sections,
  studentEnrollments,
  students,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { requireRole } from "@/lib/auth/session";
import { formatSchoolDate } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function StudentDashboardPage() {
  const { appUser } = await requireRole([USER_ROLES.STUDENT]);

  let studentCode = "—";
  let currentClassLabel = "Unassigned";
  let rollNumber: number | null = null;
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let excusedCount = 0;
  let pendingRequests = 0;
  let recentHistory: Array<{
    id: string;
    attendanceDate: string;
    status: string;
    verificationMethod: string;
  }> = [];
  let recentNotifications: Array<{
    id: string;
    title: string;
    message: string;
    isRead: boolean;
  }> = [];

  try {
    const studentRow = await db.query.students.findFirst({
      where: eq(students.userId, appUser.id),
    });

    if (studentRow) {
      studentCode = studentRow.studentCode;
      const [enrollment] = await db
        .select({
          className: classes.name,
          sectionName: sections.name,
          rollNumber: studentEnrollments.rollNumber,
        })
        .from(studentEnrollments)
        .innerJoin(classes, eq(studentEnrollments.classId, classes.id))
        .innerJoin(sections, eq(studentEnrollments.sectionId, sections.id))
        .where(
          and(
            eq(studentEnrollments.studentId, studentRow.id),
            eq(studentEnrollments.status, "active")
          )
        )
        .limit(1);

      if (enrollment) {
        currentClassLabel = `${enrollment.className} — Section ${enrollment.sectionName}`;
        rollNumber = enrollment.rollNumber;
      }
    }

    const [statusCounts, reqCount, historyRows, notifRows] = await Promise.all([
      db
        .select({
          status: attendanceRecords.status,
          count: sql<number>`count(*)::int`,
        })
        .from(attendanceRecords)
        .where(eq(attendanceRecords.subjectUserId, appUser.id))
        .groupBy(attendanceRecords.status),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(attendanceRequests)
        .where(
          and(
            eq(attendanceRequests.subjectUserId, appUser.id),
            eq(attendanceRequests.status, "pending")
          )
        ),
      db
        .select({
          id: attendanceRecords.id,
          attendanceDate: attendanceRecords.attendanceDate,
          status: attendanceRecords.status,
          verificationMethod: attendanceRecords.verificationMethod,
        })
        .from(attendanceRecords)
        .where(eq(attendanceRecords.subjectUserId, appUser.id))
        .orderBy(desc(attendanceRecords.attendanceDate))
        .limit(7),
      db
        .select({
          id: notifications.id,
          title: notifications.title,
          message: notifications.message,
          isRead: notifications.isRead,
        })
        .from(notifications)
        .where(eq(notifications.recipientUserId, appUser.id))
        .orderBy(desc(notifications.createdAt))
        .limit(5),
    ]);

    const map = new Map(statusCounts.map((r) => [r.status, r.count]));
    presentCount = map.get("present") ?? 0;
    lateCount = map.get("late") ?? 0;
    absentCount = map.get("absent") ?? 0;
    excusedCount = map.get("excused") ?? 0;
    pendingRequests = reqCount[0]?.count ?? 0;
    recentHistory = historyRows;
    recentNotifications = notifRows;
  } catch {
    // Graceful empty state if DB is not migrated yet.
  }

  const totalMarked = presentCount + lateCount + absentCount + excusedCount;
  const attendancePct =
    totalMarked > 0
      ? Math.round(((presentCount + lateCount + excusedCount) / totalMarked) * 100)
      : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${appUser.fullName}`}
        description={`Student Portal • ${formatSchoolDate(new Date())}`}
        actions={
          <Link href="/profile">
            <Button size="sm" variant="outline">
              Manage Profile
            </Button>
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>Current Enrollment</CardDescription>
            <GraduationCap className="size-4 text-zinc-400" />
          </CardHeader>
          <CardContent>
            <p className="text-base font-semibold">{currentClassLabel}</p>
            <p className="mt-1 text-xs text-zinc-500">
              ID: {studentCode} {rollNumber ? `• Roll #${rollNumber}` : ""}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>Attendance Rate</CardDescription>
            <CalendarCheck className="size-4 text-zinc-400" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">
              {attendancePct !== null ? `${attendancePct}%` : "—"}
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {totalMarked} total recorded days
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Present / Late / Absent</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">
              {presentCount} / {lateCount} / {absentCount}
            </p>
            <p className="mt-1 text-xs text-zinc-500">{excusedCount} excused</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>Pending Requests</CardDescription>
            <FileCheck2 className="size-4 text-zinc-400" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{pendingRequests}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent Attendance History</CardTitle>
            <CardDescription>
              Official records are read-only; submit an attendance request if a correction
              is needed
            </CardDescription>
          </CardHeader>
          <CardContent>
            {recentHistory.length === 0 ? (
              <EmptyState
                title="No attendance records yet"
                description="Your daily attendance history will appear here once attendance sessions are recorded."
              />
            ) : (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {recentHistory.map((row) => (
                  <li
                    key={row.id}
                    className="flex items-center justify-between py-2.5 text-sm"
                  >
                    <span>{row.attendanceDate}</span>
                    <Badge variant="outline" className="capitalize">
                      {row.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Bell className="size-4" />
                Recent Notifications
              </CardTitle>
              <CardDescription>Attendance and request updates</CardDescription>
            </div>
            <Link href="/notifications">
              <Button size="sm" variant="ghost">
                View All
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {recentNotifications.length === 0 ? (
              <EmptyState
                title="No notifications"
                description="Updates about your attendance and requests will appear here."
              />
            ) : (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {recentNotifications.map((n) => (
                  <li key={n.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">{n.title}</p>
                      {!n.isRead && <Badge>New</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-500">{n.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
