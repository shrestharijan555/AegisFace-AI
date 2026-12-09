import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  canReviewAttendanceRequest,
  hasPermission,
  PERMISSIONS,
  USER_ROLES,
} from "@/config/roles";
import {
  classifyCheckInStatus,
  calculateDurationMinutes,
  generateAttendanceCode,
} from "@/lib/attendance/engine";
import { isSectionAccessible } from "@/lib/auth/session";
import { isSafeInternalRedirect } from "@/lib/auth/validation";
import { sanitizeCsvCell } from "@/lib/utils";
import { checkRateLimit } from "@/lib/security/rate-limit";

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("System-Wide QA Campaign Regression Tests (DEF-001 through DEF-015)", () => {
  it("DEF-001: getTeacherAssignedSectionIds joins sections and enforces sections.isActive = true", () => {
    const src = readSource("src/lib/auth/session.ts");
    expect(src).toContain(".innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))");
    expect(src).toContain("eq(sections.isActive, true)");
  });

  it("DEF-002 & DEF-005 & DEF-015: academics actions validate UUIDs, verify target existence, and batch standard class/section creation", () => {
    const src = readSource("src/app/actions/academics.ts");
    expect(src).toContain("if (!z.string().uuid().safeParse(sessionId).success)");
    expect(src).toContain("if (!target) {\n        return false;\n      }");
    expect(src).toContain("if (!z.string().uuid().safeParse(sectionId).success)");
    expect(src).toContain("STANDARD_CLASSES.map(");
    expect(src).toContain("insertedClasses.flatMap(");
  });

  it("DEF-003: student creation and transfer verify active section -> class -> session hierarchy", () => {
    const src = readSource("src/app/actions/students.ts");
    expect(src).toContain("eq(sections.classId, data.classId)");
    expect(src).toContain("eq(classes.academicSessionId, data.academicSessionId)");
    expect(src).toContain("eq(sections.classId, d.targetClassId)");
    expect(src).toContain("eq(classes.academicSessionId, d.targetAcademicSessionId)");
  });

  it("DEF-004: teacher assignment verifies active teacher & active section and demotes prior primary class teacher", () => {
    const src = readSource("src/app/actions/teachers.ts");
    expect(src).toContain("if (!teacherRow || !teacherRow.isActive)");
    expect(src).toContain("if (!sectionRow || !sectionRow.isActive)");
    expect(src).toContain("set({ isPrimaryClassTeacher: false");
  });

  it("DEF-005: notification read action validates UUID and handles errors gracefully", () => {
    const src = readSource("src/app/actions/notifications.ts");
    expect(src).toContain("if (!z.string().uuid().safeParse(notificationId).success)");
    expect(src).toContain("catch {");
  });

  it("DEF-006, DEF-007 & DEF-015: attendance actions verify active section hierarchy, restrict teacher check-out to students, and batch auto-absent inserts", () => {
    const src = readSource("src/app/actions/attendance.ts");
    expect(src).toContain("eq(sections.classId, d.classId)");
    expect(src).toContain("eq(classes.academicSessionId, d.academicSessionId)");
    expect(src).toContain(
      'if (session.appUser.role === USER_ROLES.TEACHER && record.subjectType !== "student")'
    );
    expect(src).toContain("unmarked.map((s) => ({");
  });

  it("DEF-008: biometrics enrollment re-verifies active consent inside transaction & delete validates UUID", () => {
    const src = readSource("src/app/actions/biometrics.ts");
    expect(src).toContain("Biometric consent is no longer active. Template enrollment aborted.");
    expect(src).toContain("if (!z.string().uuid().safeParse(targetUserId).success)");
    expect(src).toContain("if (deleted.length > 0)");
  });

  it("DEF-009: CSV export uses unified header, UTF-8 BOM, private no-store, nosniff, and status filter", () => {
    const src = readSource("src/app/api/exports/attendance/route.ts");
    expect(src).toContain("const CSV_HEADER = [");
    expect(src).toContain("\\uFEFF");
    expect(src).toContain('"Cache-Control": "private, no-store"');
    expect(src).toContain('"X-Content-Type-Options": "nosniff"');
    expect(src).toContain("ALLOWED_STATUSES.has(statusFilter)");
  });

  it("DEF-010: student attendance requests notify section classTeacherId in addition to teacherAssignments", () => {
    const src = readSource("src/app/actions/requests.ts");
    expect(src).toContain("eq(sections.classTeacherId, teachers.id)");
  });

  it("DEF-014: AppShell hides sidebar and header in print/PDF layout", () => {
    const src = readSource("src/components/layout/app-shell.tsx");
    const printHiddenCount = (src.match(/print:hidden/g) ?? []).length;
    expect(printHiddenCount).toBeGreaterThanOrEqual(2);
  });

  it("RBAC matrix: enforces strict Admin/Teacher/Student boundaries and blocks self-approval", () => {
    expect(hasPermission(USER_ROLES.ADMIN, PERMISSIONS.MANAGE_ACADEMICS)).toBe(true);
    expect(hasPermission(USER_ROLES.TEACHER, PERMISSIONS.MANAGE_ACADEMICS)).toBe(false);
    expect(hasPermission(USER_ROLES.STUDENT, PERMISSIONS.MARK_MANUAL_ATTENDANCE)).toBe(false);

    expect(
      isSectionAccessible({
        role: USER_ROLES.TEACHER,
        targetSectionId: "sec-b",
        assignedSectionIds: ["sec-a"],
      })
    ).toBe(false);
    expect(
      isSectionAccessible({
        role: USER_ROLES.STUDENT,
        targetSectionId: "sec-a",
        assignedSectionIds: ["sec-a"],
      })
    ).toBe(false);

    // Teacher cannot self-approve or approve another teacher's request
    expect(
      canReviewAttendanceRequest({
        reviewerRole: USER_ROLES.TEACHER,
        reviewerUserId: "t-1",
        subjectUserId: "t-1",
        subjectRole: USER_ROLES.TEACHER,
      })
    ).toBe(false);
    expect(
      canReviewAttendanceRequest({
        reviewerRole: USER_ROLES.TEACHER,
        reviewerUserId: "t-1",
        subjectUserId: "t-2",
        subjectRole: USER_ROLES.TEACHER,
      })
    ).toBe(false);
    expect(
      canReviewAttendanceRequest({
        reviewerRole: USER_ROLES.TEACHER,
        reviewerUserId: "t-1",
        subjectUserId: "s-1",
        subjectRole: USER_ROLES.STUDENT,
      })
    ).toBe(true);
  });

  it("Attendance engine, CSV formula/Unicode safety, redirect safety, and rate limiter work cleanly", () => {
    // 03:30 UTC == 09:15 NPT (Asia/Kathmandu UTC+5:45)
    expect(classifyCheckInStatus(new Date("2026-12-09T03:30:00Z"), "09:15")).toBe("present");
    expect(classifyCheckInStatus(new Date("2026-12-09T03:31:00Z"), "09:15")).toBe("late");
    expect(
      calculateDurationMinutes(
        new Date("2026-12-09T03:30:00Z"),
        new Date("2026-12-09T09:30:00Z")
      )
    ).toBe(360);
    expect(() =>
      calculateDurationMinutes(
        new Date("2026-12-09T09:30:00Z"),
        new Date("2026-12-09T03:30:00Z")
      )
    ).toThrow();

    expect(generateAttendanceCode("2026-12-09", "10000000-0000-4000-8000-000000000001")).toMatch(
      /^ATT-20261209-[A-Z0-9]{10}$/
    );

    // CSV formula neutralization & Unicode preservation
    expect(sanitizeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeCsvCell("+SUM(A1,A2)")).toBe("\"'+SUM(A1,A2)\"");
    expect(sanitizeCsvCell("श्री रत्न राज्य लक्ष्मी")).toBe("श्री रत्न राज्य लक्ष्मी");

    // Open-redirect protection
    expect(isSafeInternalRedirect("/dashboard/admin")).toBe(true);
    expect(isSafeInternalRedirect("https://evil.example")).toBe(false);
    expect(isSafeInternalRedirect("//evil.example")).toBe(false);

    // Sliding-window rate limiter
    const key = `qa-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(false);
  });
});
