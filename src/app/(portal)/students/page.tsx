import Link from "next/link";
import { and, asc, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { Search, Users } from "lucide-react";
import { db } from "@/db";
import {
  academicSessions,
  classes,
  sections,
  studentEnrollments,
  students,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getTeacherAssignedSectionIds, requireRole } from "@/lib/auth/session";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import { StudentCreateForm } from "@/components/academics/student-create-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const PAGE_SIZE = 20;

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { appUser } = await requireRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);
  const isAdmin = appUser.role === USER_ROLES.ADMIN;
  const params = await searchParams;
  const searchQuery = params.q?.trim() ?? "";
  const page = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const offset = (page - 1) * PAGE_SIZE;

  let sessionOptions: Array<{ id: string; label: string }> = [];
  let classOptions: Array<{ id: string; label: string }> = [];
  let sectionOptions: Array<{ id: string; label: string; classId: string }> = [];
  let studentRows: Array<{
    studentId: string;
    studentCode: string;
    fullName: string;
    email: string;
    className: string;
    sectionName: string;
    rollNumber: number;
    isActive: boolean;
    alternativeAttendanceOnly: boolean;
  }> = [];

  try {
    if (isAdmin) {
      const [sessData, clsData, secData] = await Promise.all([
        db
          .select({ id: academicSessions.id, name: academicSessions.name })
          .from(academicSessions)
          .orderBy(desc(academicSessions.isCurrent), desc(academicSessions.startDate)),
        db
          .select({ id: classes.id, name: classes.name })
          .from(classes)
          .where(eq(classes.isActive, true))
          .orderBy(asc(classes.numericLevel)),
        db
          .select({
            id: sections.id,
            name: sections.name,
            classId: sections.classId,
          })
          .from(sections)
          .where(eq(sections.isActive, true))
          .orderBy(asc(sections.name)),
      ]);

      sessionOptions = sessData.map((s) => ({ id: s.id, label: s.name }));
      classOptions = clsData.map((c) => ({ id: c.id, label: c.name }));
      sectionOptions = secData.map((s) => ({
        id: s.id,
        label: `Section ${s.name}`,
        classId: s.classId,
      }));
    }

    const assignedSectionIds = isAdmin
      ? null
      : await getTeacherAssignedSectionIds(appUser.id);

    if (isAdmin || (assignedSectionIds && assignedSectionIds.length > 0)) {
      const conditions = [eq(studentEnrollments.status, "active")];
      if (!isAdmin && assignedSectionIds) {
        conditions.push(inArray(studentEnrollments.sectionId, assignedSectionIds));
      }
      if (searchQuery) {
        const pattern = `%${searchQuery}%`;
        const searchCond = or(
          ilike(users.fullName, pattern),
          ilike(students.studentCode, pattern),
          ilike(users.email, pattern)
        );
        if (searchCond) conditions.push(searchCond);
      }

      studentRows = await db
        .select({
          studentId: students.id,
          studentCode: students.studentCode,
          fullName: users.fullName,
          email: users.email,
          className: classes.name,
          sectionName: sections.name,
          rollNumber: studentEnrollments.rollNumber,
          isActive: students.isActive,
          alternativeAttendanceOnly: students.alternativeAttendanceOnly,
        })
        .from(studentEnrollments)
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .innerJoin(users, eq(students.userId, users.id))
        .innerJoin(classes, eq(studentEnrollments.classId, classes.id))
        .innerJoin(sections, eq(studentEnrollments.sectionId, sections.id))
        .where(and(...conditions))
        .orderBy(asc(classes.numericLevel), asc(sections.name), asc(studentEnrollments.rollNumber))
        .limit(PAGE_SIZE)
        .offset(offset);
    }
  } catch {
    studentRows = [];
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={isAdmin ? "Student Management" : "My Assigned Students"}
        description={
          isAdmin
            ? "Create student accounts, manage enrollments, and track biometric opt-out preferences"
            : "Students currently enrolled in your assigned class sections"
        }
        breadcrumbs={[
          { label: "Dashboard", href: `/dashboard/${appUser.role}` },
          { label: isAdmin ? "Students" : "My Students" },
        ]}
      />

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Register Student Account</CardTitle>
            <CardDescription>
              Creates a Supabase Auth student account and initial class/section enrollment
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StudentCreateForm
              sessions={sessionOptions}
              classes={classOptions}
              sections={sectionOptions}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Student Directory</CardTitle>
            <CardDescription>
              Showing {studentRows.length} records (Page {page})
            </CardDescription>
          </div>
          <form method="GET" className="flex w-full max-w-xs items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-zinc-400" />
              <Input
                name="q"
                defaultValue={searchQuery}
                placeholder="Search name, ID, email..."
                className="pl-9"
              />
            </div>
            <Button type="submit" size="sm" variant="outline">
              Filter
            </Button>
          </form>
        </CardHeader>
        <CardContent>
          {studentRows.length === 0 ? (
            <EmptyState
              icon={<Users className="size-5" />}
              title="No students found"
              description={
                searchQuery
                  ? "Try clearing or adjusting your search query."
                  : "No active student enrollments match your current access scope."
              }
            />
          ) : (
            <div className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Student ID</th>
                      <th className="py-2.5 pr-4 font-medium">Full Name</th>
                      <th className="py-2.5 pr-4 font-medium">Class &amp; Section</th>
                      <th className="py-2.5 pr-4 font-medium">Roll #</th>
                      <th className="py-2.5 pr-4 font-medium">Attendance Mode</th>
                      <th className="py-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {studentRows.map((s) => (
                      <tr key={s.studentId}>
                        <td className="py-3 pr-4 font-mono text-xs">{s.studentCode}</td>
                        <td className="py-3 pr-4">
                          <p className="font-medium">{s.fullName}</p>
                          <p className="text-xs text-zinc-500">{s.email}</p>
                        </td>
                        <td className="py-3 pr-4">
                          {s.className} — {s.sectionName}
                        </td>
                        <td className="py-3 pr-4">{s.rollNumber}</td>
                        <td className="py-3 pr-4">
                          <Badge variant="outline">
                            {s.alternativeAttendanceOnly ? "Manual Only" : "Standard"}
                          </Badge>
                        </td>
                        <td className="py-3">
                          <Badge variant={s.isActive ? "secondary" : "outline"}>
                            {s.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between pt-2">
                {page > 1 ? (
                  <Link
                    href={`/students?page=${page - 1}${searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : ""}`}
                  >
                    <Button size="sm" variant="outline">
                      Previous
                    </Button>
                  </Link>
                ) : (
                  <div />
                )}
                {studentRows.length === PAGE_SIZE && (
                  <Link
                    href={`/students?page=${page + 1}${searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : ""}`}
                  >
                    <Button size="sm" variant="outline">
                      Next
                    </Button>
                  </Link>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
