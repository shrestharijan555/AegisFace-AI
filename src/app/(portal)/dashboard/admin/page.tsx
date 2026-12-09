import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import {
  Activity,
  Bell,
  BookOpen,
  CalendarRange,
  FileCheck2,
  UserCheck,
  Users,
} from "lucide-react";
import { db } from "@/db";
import {
  attendanceRecords,
  attendanceRequests,
  auditLogs,
  classes,
  notifications,
  sections,
  students,
  teachers,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { requireRole } from "@/lib/auth/session";
import { formatSchoolDate, getSchoolDateISO } from "@/lib/utils";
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

export default async function AdminDashboardPage() {
  const { appUser } = await requireRole([USER_ROLES.ADMIN]);
  const todayIso = getSchoolDateISO();

  let stats = {
    totalStudents: 0,
    totalTeachers: 0,
    totalClasses: 0,
    totalSections: 0,
    pendingRequests: 0,
    todayPresent: 0,
    todayLate: 0,
    todayAbsent: 0,
    todayExcused: 0,
  };
  let recentAudit: Array<{
    id: string;
    action: string;
    entityType: string;
    createdAt: Date;
  }> = [];
  let recentNotifications: Array<{
    id: string;
    title: string;
    message: string;
    createdAt: Date;
    isRead: boolean;
  }> = [];

  try {
    const [
      studentCount,
      teacherCount,
      classCount,
      sectionCount,
      pendingCount,
      todayBreakdown,
      auditRows,
      notifRows,
    ] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(students)
        .where(eq(students.isActive, true)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(teachers)
        .where(eq(teachers.isActive, true)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(classes)
        .where(eq(classes.isActive, true)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(sections)
        .where(eq(sections.isActive, true)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(attendanceRequests)
        .where(eq(attendanceRequests.status, "pending")),
      db
        .select({
          status: attendanceRecords.status,
          count: sql<number>`count(*)::int`,
        })
        .from(attendanceRecords)
        .where(eq(attendanceRecords.attendanceDate, todayIso))
        .groupBy(attendanceRecords.status),
      db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(6),
      db
        .select({
          id: notifications.id,
          title: notifications.title,
          message: notifications.message,
          createdAt: notifications.createdAt,
          isRead: notifications.isRead,
        })
        .from(notifications)
        .where(eq(notifications.recipientUserId, appUser.id))
        .orderBy(desc(notifications.createdAt))
        .limit(5),
    ]);

    const statusMap = new Map(todayBreakdown.map((r) => [r.status, r.count]));
    stats = {
      totalStudents: studentCount[0]?.count ?? 0,
      totalTeachers: teacherCount[0]?.count ?? 0,
      totalClasses: classCount[0]?.count ?? 0,
      totalSections: sectionCount[0]?.count ?? 0,
      pendingRequests: pendingCount[0]?.count ?? 0,
      todayPresent: statusMap.get("present") ?? 0,
      todayLate: statusMap.get("late") ?? 0,
      todayAbsent: statusMap.get("absent") ?? 0,
      todayExcused: statusMap.get("excused") ?? 0,
    };
    recentAudit = auditRows;
    recentNotifications = notifRows;
  } catch {
    // Database not yet migrated or unavailable; render clean empty metrics.
  }

  const kpis = [
    { label: "Active Students", value: stats.totalStudents, icon: Users, href: "/students" },
    { label: "Active Teachers", value: stats.totalTeachers, icon: UserCheck, href: "/teachers" },
    { label: "Classes", value: stats.totalClasses, icon: BookOpen, href: "/academics/classes" },
    { label: "Sections", value: stats.totalSections, icon: CalendarRange, href: "/academics/classes" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Administrator Dashboard"
        description={`School-wide overview for ${formatSchoolDate(new Date())}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/students">
              <Button size="sm">Manage Students</Button>
            </Link>
            <Link href="/teachers">
              <Button size="sm" variant="outline">
                Manage Teachers
              </Button>
            </Link>
            <Link href="/academics/sessions">
              <Button size="sm" variant="outline">
                Academic Sessions
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.label} href={item.href}>
              <Card className="hover:border-zinc-400 dark:hover:border-zinc-700">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardDescription className="font-medium">{item.label}</CardDescription>
                  <Icon className="size-4 text-zinc-400" />
                </CardHeader>
                <CardContent>
                  <p className="text-3xl font-bold tracking-tight">{item.value}</p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Today&apos;s Attendance Overview</CardTitle>
            <CardDescription>
              Live counts for {todayIso} (Asia/Kathmandu)
            </CardDescription>
          </div>
          <Badge variant="outline">
            <FileCheck2 className="mr-1 size-3" />
            {stats.pendingRequests} pending requests
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
              <p className="text-xs text-zinc-500">Present</p>
              <p className="mt-1 text-2xl font-bold">{stats.todayPresent}</p>
            </div>
            <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
              <p className="text-xs text-zinc-500">Late</p>
              <p className="mt-1 text-2xl font-bold">{stats.todayLate}</p>
            </div>
            <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
              <p className="text-xs text-zinc-500">Absent</p>
              <p className="mt-1 text-2xl font-bold">{stats.todayAbsent}</p>
            </div>
            <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
              <p className="text-xs text-zinc-500">Excused</p>
              <p className="mt-1 text-2xl font-bold">{stats.todayExcused}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="size-4" />
              Recent Administrative Activity
            </CardTitle>
            <CardDescription>Immutable audit trail events</CardDescription>
          </CardHeader>
          <CardContent>
            {recentAudit.length === 0 ? (
              <EmptyState
                title="No activity logged yet"
                description="Administrative actions such as creating sessions, enrolling students, and assigning teachers will appear here."
              />
            ) : (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {recentAudit.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <p className="font-medium text-zinc-900 dark:text-zinc-100">
                        {entry.action}
                      </p>
                      <p className="text-xs text-zinc-500">{entry.entityType}</p>
                    </div>
                    <span className="text-xs text-zinc-400">
                      {formatSchoolDate(entry.createdAt)}
                    </span>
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
              <CardDescription>System and approval alerts</CardDescription>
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
                description="You are all caught up. New requests and administrative alerts will appear here."
              />
            ) : (
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {recentNotifications.map((n) => (
                  <li key={n.id} className="py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">{n.title}</p>
                      {!n.isRead && <Badge>New</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                      {n.message}
                    </p>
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
