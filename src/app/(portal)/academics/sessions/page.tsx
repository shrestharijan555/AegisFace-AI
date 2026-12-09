import { desc } from "drizzle-orm";
import { CalendarRange } from "lucide-react";
import { db } from "@/db";
import { academicSessions } from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { requireRole } from "@/lib/auth/session";
import { setCurrentAcademicSessionAction } from "@/app/actions/academics";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import { AcademicSessionForm } from "@/components/academics/session-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function AcademicSessionsPage() {
  await requireRole([USER_ROLES.ADMIN]);

  let sessionsList: Array<{
    id: string;
    name: string;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
    isActive: boolean;
  }> = [];

  try {
    sessionsList = await db
      .select({
        id: academicSessions.id,
        name: academicSessions.name,
        startDate: academicSessions.startDate,
        endDate: academicSessions.endDate,
        isCurrent: academicSessions.isCurrent,
        isActive: academicSessions.isActive,
      })
      .from(academicSessions)
      .orderBy(desc(academicSessions.isCurrent), desc(academicSessions.startDate));
  } catch {
    sessionsList = [];
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic Sessions"
        description="Configure school academic years and preserve historical attendance across sessions"
        breadcrumbs={[
          { label: "Dashboard", href: "/dashboard/admin" },
          { label: "Academic Sessions" },
        ]}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Create Academic Session</CardTitle>
          <CardDescription>
            Optionally auto-provision Nursery through Grade 12 with Sections A, B, and C
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AcademicSessionForm />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Configured Sessions</CardTitle>
          <CardDescription>{sessionsList.length} total sessions</CardDescription>
        </CardHeader>
        <CardContent>
          {sessionsList.length === 0 ? (
            <EmptyState
              icon={<CalendarRange className="size-5" />}
              title="No academic sessions created"
              description="Create your first academic session above to begin organizing classes, sections, and student enrollments."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Session Name</th>
                    <th className="py-2.5 pr-4 font-medium">Start Date</th>
                    <th className="py-2.5 pr-4 font-medium">End Date</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {sessionsList.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 pr-4 font-medium">{s.name}</td>
                      <td className="py-3 pr-4 text-zinc-600 dark:text-zinc-400">
                        {s.startDate}
                      </td>
                      <td className="py-3 pr-4 text-zinc-600 dark:text-zinc-400">
                        {s.endDate}
                      </td>
                      <td className="py-3 pr-4">
                        {s.isCurrent ? (
                          <Badge>Current</Badge>
                        ) : s.isActive ? (
                          <Badge variant="secondary">Active</Badge>
                        ) : (
                          <Badge variant="outline">Archived</Badge>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        {!s.isCurrent && (
                          <form
                            action={async () => {
                              "use server";
                              await setCurrentAcademicSessionAction(s.id);
                            }}
                          >
                            <Button size="sm" variant="outline" type="submit">
                              Set Current
                            </Button>
                          </form>
                        )}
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
