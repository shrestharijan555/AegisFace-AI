import { and, desc, eq, inArray, or } from "drizzle-orm";
import { FileCheck2 } from "lucide-react";
import { db } from "@/db";
import {
  attendanceRecords,
  attendanceRequests,
  classes,
  sections,
  students,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getTeacherAssignedSectionIds, requireAuthUser } from "@/lib/auth/session";
import { getSchoolDateISO } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import {
  RequestReviewControls,
  SubmitRequestForm,
} from "@/components/requests/requests-workspace";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function AttendanceRequestsPage() {
  const { appUser } = await requireAuthUser();
  const todayIso = getSchoolDateISO();
  const role = appUser.role;

  let requestsList: Array<{
    id: string;
    subjectUserId: string;
    subjectName: string;
    subjectType: "student" | "teacher";
    studentCode: string | null;
    className: string | null;
    sectionName: string | null;
    existingStatus: string | null;
    attendanceDate: string;
    requestedStatus: string;
    reason: string;
    status: "pending" | "approved" | "rejected";
    reviewerComments: string | null;
    createdAt: Date;
  }> = [];

  const selectFields = {
    id: attendanceRequests.id,
    subjectUserId: attendanceRequests.subjectUserId,
    subjectName: users.fullName,
    subjectType: attendanceRequests.subjectType,
    studentCode: students.studentCode,
    className: classes.name,
    sectionName: sections.name,
    existingStatus: attendanceRecords.status,
    attendanceDate: attendanceRequests.attendanceDate,
    requestedStatus: attendanceRequests.requestedStatus,
    reason: attendanceRequests.reason,
    status: attendanceRequests.status,
    reviewerComments: attendanceRequests.reviewerComments,
    createdAt: attendanceRequests.createdAt,
  };

  if (role === USER_ROLES.ADMIN) {
    requestsList = await db
      .select(selectFields)
      .from(attendanceRequests)
      .innerJoin(users, eq(attendanceRequests.subjectUserId, users.id))
      .leftJoin(students, eq(students.userId, users.id))
      .leftJoin(classes, eq(attendanceRequests.classId, classes.id))
      .leftJoin(sections, eq(attendanceRequests.sectionId, sections.id))
      .leftJoin(
        attendanceRecords,
        eq(attendanceRequests.attendanceRecordId, attendanceRecords.id)
      )
      .orderBy(desc(attendanceRequests.createdAt))
      .limit(100);
  } else if (role === USER_ROLES.TEACHER) {
    const assignedSectionIds = await getTeacherAssignedSectionIds(appUser.id);
    const scopeFilter =
      assignedSectionIds.length > 0
        ? or(
            eq(attendanceRequests.subjectUserId, appUser.id),
            and(
              eq(attendanceRequests.subjectType, "student"),
              inArray(attendanceRequests.sectionId, assignedSectionIds)
            )
          )
        : eq(attendanceRequests.subjectUserId, appUser.id);

    requestsList = await db
      .select(selectFields)
      .from(attendanceRequests)
      .innerJoin(users, eq(attendanceRequests.subjectUserId, users.id))
      .leftJoin(students, eq(students.userId, users.id))
      .leftJoin(classes, eq(attendanceRequests.classId, classes.id))
      .leftJoin(sections, eq(attendanceRequests.sectionId, sections.id))
      .leftJoin(
        attendanceRecords,
        eq(attendanceRequests.attendanceRecordId, attendanceRecords.id)
      )
      .where(scopeFilter)
      .orderBy(desc(attendanceRequests.createdAt))
      .limit(100);
  } else {
    requestsList = await db
      .select(selectFields)
      .from(attendanceRequests)
      .innerJoin(users, eq(attendanceRequests.subjectUserId, users.id))
      .leftJoin(students, eq(students.userId, users.id))
      .leftJoin(classes, eq(attendanceRequests.classId, classes.id))
      .leftJoin(sections, eq(attendanceRequests.sectionId, sections.id))
      .leftJoin(
        attendanceRecords,
        eq(attendanceRequests.attendanceRecordId, attendanceRecords.id)
      )
      .where(eq(attendanceRequests.subjectUserId, appUser.id))
      .orderBy(desc(attendanceRequests.createdAt))
      .limit(50);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={role === USER_ROLES.STUDENT ? "Request Attendance" : "Attendance Requests"}
        description="Submit attendance correction requests and review requests within your authorization scope"
        breadcrumbs={[
          { label: "Dashboard", href: `/dashboard/${role}` },
          { label: "Attendance Requests" },
        ]}
      />

      {(role === USER_ROLES.STUDENT || role === USER_ROLES.TEACHER) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Submit New Request</CardTitle>
            <CardDescription>
              Use this whenever camera recognition was unavailable, missed, or needs
              correction
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SubmitRequestForm defaultDate={todayIso} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Request Queue &amp; History</CardTitle>
          <CardDescription>{requestsList.length} requests in your scope</CardDescription>
        </CardHeader>
        <CardContent>
          {requestsList.length === 0 ? (
            <EmptyState
              icon={<FileCheck2 className="size-5" />}
              title="No attendance requests found"
              description="Submitted attendance requests and approval decisions will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Requester &amp; Class</th>
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">Current → Requested</th>
                    <th className="py-2.5 pr-4 font-medium">Reason</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {requestsList.map((r) => {
                    const canReview =
                      r.status === "pending" &&
                      r.subjectUserId !== appUser.id &&
                      (role === USER_ROLES.ADMIN ||
                        (role === USER_ROLES.TEACHER && r.subjectType === "student"));

                    return (
                      <tr key={r.id}>
                        <td className="py-3 pr-4">
                          <p className="font-medium">{r.subjectName}</p>
                          <p className="text-xs text-zinc-500">
                            {r.studentCode ? `${r.studentCode} • ` : `${r.subjectType} • `}
                            {r.className
                              ? `${r.className}${r.sectionName ? ` - ${r.sectionName}` : ""}`
                              : "School Staff"}
                          </p>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs">{r.attendanceDate}</td>
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="text-zinc-500 capitalize">
                              {r.existingStatus ?? "Unmarked"}
                            </span>
                            <span className="text-zinc-400">→</span>
                            <Badge variant="outline" className="capitalize">
                              {r.requestedStatus}
                            </Badge>
                          </div>
                        </td>
                        <td className="max-w-xs py-3 pr-4 text-xs text-zinc-600 dark:text-zinc-400">
                          {r.reason}
                          {r.reviewerComments && (
                            <p className="mt-1 text-[11px] text-zinc-400">
                              Reviewer: {r.reviewerComments}
                            </p>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <Badge
                            variant={
                              r.status === "approved"
                                ? "secondary"
                                : r.status === "rejected"
                                ? "destructive"
                                : "outline"
                            }
                            className="capitalize"
                          >
                            {r.status}
                          </Badge>
                        </td>
                        <td className="py-3 text-right">
                          {canReview ? (
                            <RequestReviewControls
                              requestId={r.id}
                              subjectName={r.subjectName}
                              attendanceDate={r.attendanceDate}
                              requestedStatus={r.requestedStatus}
                            />
                          ) : (
                            <span className="text-xs text-zinc-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
