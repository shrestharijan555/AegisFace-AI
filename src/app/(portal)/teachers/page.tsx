import { asc, eq, ilike, or } from "drizzle-orm";
import { Search, UserCheck } from "lucide-react";
import { db } from "@/db";
import { classes, sections, teacherAssignments, teachers, users } from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { requireRole } from "@/lib/auth/session";
import {
  toggleTeacherStatusAction,
  unassignTeacherFromSectionAction,
} from "@/app/actions/teachers";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import {
  TeacherAssignForm,
  TeacherCreateForm,
} from "@/components/academics/teacher-forms";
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

export default async function TeachersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireRole([USER_ROLES.ADMIN]);
  const params = await searchParams;
  const searchQuery = params.q?.trim() ?? "";

  let teacherList: Array<{
    teacherId: string;
    employeeCode: string;
    fullName: string;
    email: string;
    department: string | null;
    designation: string | null;
    isActive: boolean;
  }> = [];
  let sectionOptions: Array<{ id: string; label: string }> = [];
  let activeAssignments: Array<{
    assignmentId: string;
    teacherId: string;
    className: string;
    sectionName: string;
    isPrimary: boolean;
  }> = [];

  try {
    const pattern = searchQuery ? `%${searchQuery}%` : null;

    const [tRows, secRows, assignRows] = await Promise.all([
      db
        .select({
          teacherId: teachers.id,
          employeeCode: teachers.employeeCode,
          fullName: users.fullName,
          email: users.email,
          department: teachers.department,
          designation: teachers.designation,
          isActive: teachers.isActive,
        })
        .from(teachers)
        .innerJoin(users, eq(teachers.userId, users.id))
        .where(
          pattern
            ? or(
                ilike(users.fullName, pattern),
                ilike(teachers.employeeCode, pattern),
                ilike(users.email, pattern)
              )
            : undefined
        )
        .orderBy(asc(users.fullName)),
      db
        .select({
          id: sections.id,
          sectionName: sections.name,
          className: classes.name,
        })
        .from(sections)
        .innerJoin(classes, eq(sections.classId, classes.id))
        .where(eq(sections.isActive, true))
        .orderBy(asc(classes.numericLevel), asc(sections.name)),
      db
        .select({
          assignmentId: teacherAssignments.id,
          teacherId: teacherAssignments.teacherId,
          className: classes.name,
          sectionName: sections.name,
          isPrimary: teacherAssignments.isPrimaryClassTeacher,
        })
        .from(teacherAssignments)
        .innerJoin(sections, eq(teacherAssignments.sectionId, sections.id))
        .innerJoin(classes, eq(sections.classId, classes.id))
        .where(eq(teacherAssignments.isActive, true)),
    ]);

    teacherList = tRows;
    sectionOptions = secRows.map((s) => ({
      id: s.id,
      label: `${s.className} — Section ${s.sectionName}`,
    }));
    activeAssignments = assignRows;
  } catch {
    teacherList = [];
  }

  const assignmentsByTeacher = new Map<string, typeof activeAssignments>();
  for (const a of activeAssignments) {
    const list = assignmentsByTeacher.get(a.teacherId) ?? [];
    list.push(a);
    assignmentsByTeacher.set(a.teacherId, list);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Teacher Management"
        description="Provision teacher accounts and manage authorized class/section assignments"
        breadcrumbs={[
          { label: "Dashboard", href: "/dashboard/admin" },
          { label: "Teachers" },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create Teacher Account</CardTitle>
            <CardDescription>
              Provision a teacher account with zero default section access until assigned
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TeacherCreateForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Assign Teacher to Section</CardTitle>
            <CardDescription>
              Teachers can be assigned to multiple classes and sections
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TeacherAssignForm
              teachers={teacherList
                .filter((t) => t.isActive)
                .map((t) => ({
                  id: t.teacherId,
                  label: `${t.fullName} (${t.employeeCode})`,
                }))}
              sections={sectionOptions}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Teacher Directory</CardTitle>
            <CardDescription>{teacherList.length} teacher accounts</CardDescription>
          </div>
          <form method="GET" className="flex w-full max-w-xs items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-zinc-400" />
              <Input
                name="q"
                defaultValue={searchQuery}
                placeholder="Search teacher or ID..."
                className="pl-9"
              />
            </div>
            <Button type="submit" size="sm" variant="outline">
              Filter
            </Button>
          </form>
        </CardHeader>
        <CardContent>
          {teacherList.length === 0 ? (
            <EmptyState
              icon={<UserCheck className="size-5" />}
              title="No teachers found"
              description="Create a teacher account above to begin assigning classes and sections."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Employee ID</th>
                    <th className="py-2.5 pr-4 font-medium">Teacher</th>
                    <th className="py-2.5 pr-4 font-medium">Assigned Sections</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {teacherList.map((t) => {
                    const assigned = assignmentsByTeacher.get(t.teacherId) ?? [];
                    return (
                      <tr key={t.teacherId}>
                        <td className="py-3 pr-4 font-mono text-xs">{t.employeeCode}</td>
                        <td className="py-3 pr-4">
                          <p className="font-medium">{t.fullName}</p>
                          <p className="text-xs text-zinc-500">
                            {t.email}
                            {t.department ? ` • ${t.department}` : ""}
                          </p>
                        </td>
                        <td className="py-3 pr-4">
                          {assigned.length === 0 ? (
                            <span className="text-xs text-zinc-400">None assigned</span>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {assigned.map((a) => (
                                <form
                                  key={a.assignmentId}
                                  action={async () => {
                                    "use server";
                                    await unassignTeacherFromSectionAction(a.assignmentId);
                                  }}
                                >
                                  <button
                                    type="submit"
                                    title="Click to remove section assignment"
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-zinc-300 px-2 py-0.5 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                                  >
                                    {a.className}-{a.sectionName}
                                    {a.isPrimary ? " ★" : ""}
                                    <span className="text-zinc-400">×</span>
                                  </button>
                                </form>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <Badge variant={t.isActive ? "secondary" : "outline"}>
                            {t.isActive ? "Active" : "Inactive"}
                          </Badge>
                        </td>
                        <td className="py-3 text-right">
                          <form
                            action={async () => {
                              "use server";
                              await toggleTeacherStatusAction(t.teacherId, !t.isActive);
                            }}
                          >
                            <Button size="sm" variant="outline" type="submit">
                              {t.isActive ? "Deactivate" : "Activate"}
                            </Button>
                          </form>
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
