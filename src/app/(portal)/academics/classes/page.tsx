import { asc, desc, eq, inArray } from "drizzle-orm";
import { BookOpen } from "lucide-react";
import { db } from "@/db";
import { academicSessions, classes, sections, teachers, users } from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getTeacherAssignedSectionIds, requireRole } from "@/lib/auth/session";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import {
  CreateClassForm,
  CreateSectionForm,
} from "@/components/academics/class-section-forms";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function ClassesAndSectionsPage() {
  const { appUser } = await requireRole([USER_ROLES.ADMIN, USER_ROLES.TEACHER]);
  const isAdmin = appUser.role === USER_ROLES.ADMIN;

  let sessionOptions: Array<{ id: string; label: string }> = [];
  let classOptions: Array<{ id: string; label: string }> = [];
  let teacherOptions: Array<{ id: string; label: string }> = [];
  let sectionRows: Array<{
    sectionId: string;
    sectionName: string;
    roomNumber: string | null;
    sectionActive: boolean;
    className: string;
    numericLevel: number;
    sessionName: string;
  }> = [];

  try {
    if (isAdmin) {
      const [sessionsData, classesData, teachersData, allSections] = await Promise.all([
        db
          .select({ id: academicSessions.id, name: academicSessions.name })
          .from(academicSessions)
          .orderBy(desc(academicSessions.isCurrent), desc(academicSessions.startDate)),
        db
          .select({
            id: classes.id,
            name: classes.name,
            sessionName: academicSessions.name,
          })
          .from(classes)
          .innerJoin(academicSessions, eq(classes.academicSessionId, academicSessions.id))
          .orderBy(asc(classes.numericLevel)),
        db
          .select({
            id: teachers.id,
            fullName: users.fullName,
            code: teachers.employeeCode,
          })
          .from(teachers)
          .innerJoin(users, eq(teachers.userId, users.id))
          .where(eq(teachers.isActive, true)),
        db
          .select({
            sectionId: sections.id,
            sectionName: sections.name,
            roomNumber: sections.roomNumber,
            sectionActive: sections.isActive,
            className: classes.name,
            numericLevel: classes.numericLevel,
            sessionName: academicSessions.name,
          })
          .from(sections)
          .innerJoin(classes, eq(sections.classId, classes.id))
          .innerJoin(academicSessions, eq(classes.academicSessionId, academicSessions.id))
          .orderBy(asc(classes.numericLevel), asc(sections.name)),
      ]);

      sessionOptions = sessionsData.map((s) => ({ id: s.id, label: s.name }));
      classOptions = classesData.map((c) => ({
        id: c.id,
        label: `${c.name} (${c.sessionName})`,
      }));
      teacherOptions = teachersData.map((t) => ({
        id: t.id,
        label: `${t.fullName} (${t.code})`,
      }));
      sectionRows = allSections;
    } else {
      const assignedIds = await getTeacherAssignedSectionIds(appUser.id);
      if (assignedIds.length > 0) {
        sectionRows = await db
          .select({
            sectionId: sections.id,
            sectionName: sections.name,
            roomNumber: sections.roomNumber,
            sectionActive: sections.isActive,
            className: classes.name,
            numericLevel: classes.numericLevel,
            sessionName: academicSessions.name,
          })
          .from(sections)
          .innerJoin(classes, eq(sections.classId, classes.id))
          .innerJoin(academicSessions, eq(classes.academicSessionId, academicSessions.id))
          .where(inArray(sections.id, assignedIds))
          .orderBy(asc(classes.numericLevel), asc(sections.name));
      }
    }
  } catch {
    sectionRows = [];
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={isAdmin ? "Classes & Sections" : "My Assigned Classes"}
        description={
          isAdmin
            ? "Manage Nursery through Grade 12, custom classes, and Sections A–Z"
            : "Classes and sections currently assigned to you"
        }
        breadcrumbs={[
          { label: "Dashboard", href: `/dashboard/${appUser.role}` },
          { label: isAdmin ? "Classes & Sections" : "My Classes" },
        ]}
      />

      {isAdmin && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Add Class</CardTitle>
              <CardDescription>Create standard or custom grade levels</CardDescription>
            </CardHeader>
            <CardContent>
              <CreateClassForm sessions={sessionOptions} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Add Section</CardTitle>
              <CardDescription>Support Sections A–Z or custom alphanumeric names</CardDescription>
            </CardHeader>
            <CardContent>
              <CreateSectionForm classes={classOptions} teachers={teacherOptions} />
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Sections Directory</CardTitle>
          <CardDescription>{sectionRows.length} sections visible in your scope</CardDescription>
        </CardHeader>
        <CardContent>
          {sectionRows.length === 0 ? (
            <EmptyState
              icon={<BookOpen className="size-5" />}
              title={isAdmin ? "No sections configured yet" : "No classes assigned"}
              description={
                isAdmin
                  ? "Create an academic session or add classes and sections above."
                  : "You currently have no assigned class sections. Please contact an administrator."
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Class</th>
                    <th className="py-2.5 pr-4 font-medium">Section</th>
                    <th className="py-2.5 pr-4 font-medium">Room</th>
                    <th className="py-2.5 pr-4 font-medium">Session</th>
                    <th className="py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {sectionRows.map((row) => (
                    <tr key={row.sectionId}>
                      <td className="py-3 pr-4 font-medium">{row.className}</td>
                      <td className="py-3 pr-4">Section {row.sectionName}</td>
                      <td className="py-3 pr-4 text-zinc-500">
                        {row.roomNumber ?? "—"}
                      </td>
                      <td className="py-3 pr-4 text-zinc-500">{row.sessionName}</td>
                      <td className="py-3">
                        <Badge variant={row.sectionActive ? "secondary" : "outline"}>
                          {row.sectionActive ? "Active" : "Inactive"}
                        </Badge>
                      </td>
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
