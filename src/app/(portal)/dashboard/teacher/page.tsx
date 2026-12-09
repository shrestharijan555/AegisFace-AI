import Link from "next/link";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { Bell, BookOpen, FileCheck2, Users } from "lucide-react";
import { db } from "@/db";
import {
  attendanceRecords,
  attendanceRequests,
  classes,
  notifications,
  sections,
  studentEnrollments,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getTeacherAssignedSectionIds, requireRole } from "@/lib/auth/session";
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

export default async function TeacherDashboardPage() {
  const { appUser } = await requireRole([USER_ROLES.TEACHER]);
  const todayIso = getSchoolDateISO();

  let assignedSections: Array<{
    sectionId: string;
    sectionName: string;
    className: string;
    roomNumber: string | null;
  }> = [];
  let assignedStudentCount = 0;
  let pendingStudentRequests = 0;
  let todayPresent = 0;
  let todayLate = 0;
  let todayAbsent = 0;
  let recentNotifications: Array<{
    id: string;
    title: string;
    message: string;
    isRead: boolean;
  }> = [];

  try {
    const sectionIds = await getTeacherAssignedSectionIds(appUser.id);

    if (sectionIds.length > 0) {
      const [secRows, studentCountRow, reqCountRow, todayRows] = await Promise.all([
        db
          .select({
            sectionId: sections.id,
            sectionName: sections.name,
            className: classes.name,
            roomNumber: sections.roomNumber,
          })
          .from(sections)
          .innerJoin(classes, eq(sections.classId, classes.id))
          .where(inArray(sections.id, sectionIds)),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(studentEnrollments)
          .where(
            and(
              inArray(studentEnrollments.sectionId, sectionIds),
              eq(studentEnrollments.status, "active")
            )
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(attendanceRequests)
          .where(
            and(
              inArray(attendanceRequests.sectionId, sectionIds),
              eq(attendanceRequests.subjectType, "student"),
              eq(attendanceRequests.status, "pending")
            )
          ),
        db
          .select({
            status: attendanceRecords.status,
            count: sql<number>`count(*)::int`,
          })
          .from(attendanceRecords)
          .where(
            and(
              inArray(attendanceRecords.sectionId, sectionIds),
              eq(attendanceRecords.attendanceDate, todayIso)
            )
          )
          .groupBy(attendanceRecords.status),
      ]);

      assignedSections = secRows;
      assignedStudentCount = studentCountRow[0]?.count ?? 0;
      pendingStudentRequests = reqCountRow[0]?.count ?? 0;
      const map = new Map(todayRows.map((r) => [r.status, r.count]));
      todayPresent = map.get("present") ?? 0;
      todayLate = map.get("late") ?? 0;
      todayAbsent = map.get("absent") ?? 0;
    }

    recentNotifications = await db
      .select({
        id: notifications.id,
        title: notifications.title,
        message: notifications.message,
        isRead: notifications.isRead,
      })
      .from(notifications)
      .where(eq(notifications.recipientUserId, appUser.id))
      .orderBy(desc(notifications.createdAt))
      .limit(5);
  } catch {
    // Render empty states safely if database is not yet migrated.
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teacher Dashboard"
        description={`Assigned class overview for ${formatSchoolDate(new Date())}`}
        actions={
          <div className="flex gap-2">
            <Link href="/students">
              <Button size="sm">My Students</Button>
            </Link>
            <Link href="/academics/classes">
              <Button size="sm" variant="outline">
                My Classes
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>Assigned Sections</CardDescription>
            <BookOpen className="size-4 text-zinc-400" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{assignedSections.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>Assigned Students</CardDescription>
            <Users className="size-4 text-zinc-400" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{assignedStudentCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>Present / Late Today</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">
              {todayPresent} <span className="text-base font-normal text-zinc-400">/ {todayLate}</span>
            </p>
            <p className="mt-1 text-xs text-zinc-500">{todayAbsent} absent</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription>Pending Student Requests</CardDescription>
            <FileCheck2 className="size-4 text-zinc-400" />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{pendingStudentRequests}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">My Assigned Sections</CardTitle>
            <CardDescription>
              Access is scoped exclusively to these authorized sections
            </CardDescription>
          </CardHeader>
          <CardContent>
            {assignedSections.length === 0 ? (
              <EmptyState
                title="No sections assigned yet"
                description="Contact the school administrator to assign your classes and sections."
              />
            ) : (
              <div className="space-y-2">
                {assignedSections.map((sec) => (
                  <div
                    key={sec.sectionId}
                    className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2.5 dark:border-zinc-800"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {sec.className} — Section {sec.sectionName}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {sec.roomNumber ? `Room ${sec.roomNumber}` : "Room unassigned"}
                      </p>
                    </div>
                    <Badge variant="secondary">Authorized</Badge>
                  </div>
                ))}
              </div>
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
              <CardDescription>Updates relevant to your classes</CardDescription>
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
                description="Student requests and section assignment updates will appear here."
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
