"use server";

import { and, eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { classes, sections, studentEnrollments, students, teachers, users } from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getAppUser, getTeacherAssignedSectionIds } from "@/lib/auth/session";

export interface GlobalSearchResult {
  id: string;
  category: "student" | "teacher" | "section" | "page";
  title: string;
  subtitle: string;
  href: string;
}

/**
 * Role-scoped global search for Ctrl/Cmd+K command palette.
 * Strictly enforces RBAC so inaccessible records are never returned.
 */
export async function globalSearchAction(
  rawQuery: string
): Promise<GlobalSearchResult[]> {
  const session = await getAppUser();
  if (!session) return [];

  const query = rawQuery.trim();
  if (query.length < 2) return [];

  const pattern = `%${query}%`;
  const results: GlobalSearchResult[] = [];
  const role = session.appUser.role;

  try {
    if (role === USER_ROLES.ADMIN) {
      const [studentRows, teacherRows, sectionRows] = await Promise.all([
        db
          .select({
            id: students.id,
            code: students.studentCode,
            fullName: users.fullName,
            email: users.email,
          })
          .from(students)
          .innerJoin(users, eq(students.userId, users.id))
          .where(
            or(
              ilike(users.fullName, pattern),
              ilike(students.studentCode, pattern),
              ilike(users.email, pattern)
            )
          )
          .limit(5),
        db
          .select({
            id: teachers.id,
            code: teachers.employeeCode,
            fullName: users.fullName,
            department: teachers.department,
          })
          .from(teachers)
          .innerJoin(users, eq(teachers.userId, users.id))
          .where(
            or(
              ilike(users.fullName, pattern),
              ilike(teachers.employeeCode, pattern)
            )
          )
          .limit(5),
        db
          .select({
            id: sections.id,
            sectionName: sections.name,
            className: classes.name,
          })
          .from(sections)
          .innerJoin(classes, eq(sections.classId, classes.id))
          .where(or(ilike(classes.name, pattern), ilike(sections.name, pattern)))
          .limit(5),
      ]);

      for (const s of studentRows) {
        results.push({
          id: `student-${s.id}`,
          category: "student",
          title: s.fullName,
          subtitle: `${s.code} • ${s.email}`,
          href: `/students?q=${encodeURIComponent(s.code)}`,
        });
      }
      for (const t of teacherRows) {
        results.push({
          id: `teacher-${t.id}`,
          category: "teacher",
          title: t.fullName,
          subtitle: `${t.code}${t.department ? ` • ${t.department}` : ""}`,
          href: `/teachers?q=${encodeURIComponent(t.code)}`,
        });
      }
      for (const sec of sectionRows) {
        results.push({
          id: `section-${sec.id}`,
          category: "section",
          title: `${sec.className} — Section ${sec.sectionName}`,
          subtitle: "Class Section",
          href: "/academics/classes",
        });
      }
    } else if (role === USER_ROLES.TEACHER) {
      const assignedSectionIds = await getTeacherAssignedSectionIds(session.appUser.id);
      if (assignedSectionIds.length > 0) {
        const scopedStudents = await db
          .select({
            id: students.id,
            code: students.studentCode,
            fullName: users.fullName,
          })
          .from(studentEnrollments)
          .innerJoin(students, eq(studentEnrollments.studentId, students.id))
          .innerJoin(users, eq(students.userId, users.id))
          .where(
            and(
              inArray(studentEnrollments.sectionId, assignedSectionIds),
              eq(studentEnrollments.status, "active"),
              or(ilike(users.fullName, pattern), ilike(students.studentCode, pattern))
            )
          )
          .limit(6);

        for (const s of scopedStudents) {
          results.push({
            id: `student-${s.id}`,
            category: "student",
            title: s.fullName,
            subtitle: s.code,
            href: `/students?q=${encodeURIComponent(s.code)}`,
          });
        }
      }
    }
    // Students never search other users' private records.
  } catch {
    return [];
  }

  return results;
}
