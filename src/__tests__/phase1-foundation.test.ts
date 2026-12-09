import { describe, expect, it } from "vitest";
import {
  PERMISSIONS,
  USER_ROLES,
  canReviewAttendanceRequest,
  hasPermission,
  isAtLeastRole,
} from "@/config/roles";
import { parseEnv } from "@/config/env";
import {
  formatSchoolDate,
  formatSchoolTime,
  getSchoolDateISO,
  sanitizeCsvCell,
} from "@/lib/utils";

describe("Phase 1 Foundation — RBAC & Permissions", () => {
  it("defines exactly three primary roles", () => {
    expect(Object.values(USER_ROLES)).toEqual(["admin", "teacher", "student"]);
  });

  it("grants administrator all permissions", () => {
    for (const permission of Object.values(PERMISSIONS)) {
      expect(hasPermission(USER_ROLES.ADMIN, permission)).toBe(true);
    }
  });

  it("restricts students from staff and admin permissions", () => {
    expect(hasPermission(USER_ROLES.STUDENT, PERMISSIONS.VIEW_OWN_ATTENDANCE)).toBe(true);
    expect(
      hasPermission(USER_ROLES.STUDENT, PERMISSIONS.SUBMIT_OWN_ATTENDANCE_REQUEST)
    ).toBe(true);
    expect(
      hasPermission(USER_ROLES.STUDENT, PERMISSIONS.MANAGE_OWN_BIOMETRIC_CONSENT)
    ).toBe(true);

    expect(hasPermission(USER_ROLES.STUDENT, PERMISSIONS.MARK_MANUAL_ATTENDANCE)).toBe(
      false
    );
    expect(hasPermission(USER_ROLES.STUDENT, PERMISSIONS.REVIEW_STUDENT_REQUESTS)).toBe(
      false
    );
    expect(hasPermission(USER_ROLES.STUDENT, PERMISSIONS.VIEW_AUDIT_LOGS)).toBe(false);
  });

  it("enforces role hierarchy accurately", () => {
    expect(isAtLeastRole("admin", "teacher")).toBe(true);
    expect(isAtLeastRole("teacher", "student")).toBe(true);
    expect(isAtLeastRole("teacher", "admin")).toBe(false);
    expect(isAtLeastRole("student", "teacher")).toBe(false);
  });

  it("prevents teachers from ever approving their own attendance requests", () => {
    expect(
      canReviewAttendanceRequest({
        reviewerRole: "teacher",
        reviewerUserId: "teacher-1",
        subjectUserId: "teacher-1",
        subjectRole: "teacher",
      })
    ).toBe(false);

    expect(
      canReviewAttendanceRequest({
        reviewerRole: "teacher",
        reviewerUserId: "teacher-1",
        subjectUserId: "teacher-2",
        subjectRole: "teacher",
      })
    ).toBe(false);

    expect(
      canReviewAttendanceRequest({
        reviewerRole: "teacher",
        reviewerUserId: "teacher-1",
        subjectUserId: "student-1",
        subjectRole: "student",
      })
    ).toBe(true);

    expect(
      canReviewAttendanceRequest({
        reviewerRole: "admin",
        reviewerUserId: "admin-1",
        subjectUserId: "teacher-1",
        subjectRole: "teacher",
      })
    ).toBe(true);
  });
});

describe("Phase 1 Foundation — Timezone & CSV Safety Utilities", () => {
  it("formats UTC timestamps in Asia/Kathmandu (+05:45)", () => {
    // 2026-04-15T03:30:00Z is 09:15 in Asia/Kathmandu
    const utcDate = new Date("2026-04-15T03:30:00.000Z");
    expect(formatSchoolTime(utcDate)).toBe("09:15");
    expect(getSchoolDateISO(utcDate)).toBe("2026-04-15");
    expect(formatSchoolDate(utcDate)).toContain("2026");
  });

  it("sanitizes spreadsheet formula injection vectors in CSV cells", () => {
    expect(sanitizeCsvCell("=SUM(A1:A5)")).toBe("'=SUM(A1:A5)");
    expect(sanitizeCsvCell("+12345")).toBe("'+12345");
    expect(sanitizeCsvCell("-10")).toBe("'-10");
    expect(sanitizeCsvCell("@cmd")).toBe("'@cmd");
    expect(sanitizeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');
    expect(sanitizeCsvCell("Normal Student")).toBe("Normal Student");
  });

  it("parses default environment configuration safely in development", () => {
    const parsed = parseEnv({ NODE_ENV: "test" });
    expect(parsed.APP_TIMEZONE).toBe("Asia/Kathmandu");
    expect(parsed.BIOMETRIC_RETENTION_DAYS).toBe(1095);
    expect(parsed.NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
  });
});
