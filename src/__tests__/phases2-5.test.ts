import { describe, expect, it } from "vitest";
import { getTableName } from "drizzle-orm";
import * as schema from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getRoleDashboardPath, isSectionAccessible } from "@/lib/auth/session";
import {
  forgotPasswordSchema,
  isSafeInternalRedirect,
  loginSchema,
  resetPasswordSchema,
  updateProfileSchema,
} from "@/lib/auth/validation";
import {
  STANDARD_CLASSES,
  academicSessionSchema,
  createStudentSchema,
  createTeacherSchema,
  schoolClassSchema,
  sectionSchema,
  teacherAssignmentSchema,
  transferStudentSchema,
} from "@/lib/academics/validation";
import { ROLE_NAV_ITEMS } from "@/components/layout/nav-config";

describe("Stage 1 — Database Schema & Security Foundation", () => {
  it("exports all 20 normalized PostgreSQL tables", () => {
    const tables = [
      schema.users,
      schema.userProfiles,
      schema.teachers,
      schema.students,
      schema.academicSessions,
      schema.classes,
      schema.sections,
      schema.teacherAssignments,
      schema.studentEnrollments,
      schema.attendanceSchedules,
      schema.attendanceSessions,
      schema.attendanceRecords,
      schema.attendanceRequests,
      schema.attendanceCorrections,
      schema.biometricConsents,
      schema.faceTemplates,
      schema.notifications,
      schema.holidays,
      schema.auditLogs,
      schema.systemSettings,
    ];

    expect(tables).toHaveLength(20);
    const tableNames = tables.map((t) => getTableName(t));
    expect(tableNames).toContain("users");
    expect(tableNames).toContain("student_enrollments");
    expect(tableNames).toContain("attendance_records");
    expect(tableNames).toContain("attendance_requests");
    expect(tableNames).toContain("face_templates");
    expect(tableNames).toContain("audit_logs");
  });

  it("enforces strict section scope isolation for admin, teacher, and student", () => {
    expect(
      isSectionAccessible({
        role: USER_ROLES.ADMIN,
        targetSectionId: "sec-any",
        assignedSectionIds: [],
      })
    ).toBe(true);

    // Unassigned teacher has zero section access
    expect(
      isSectionAccessible({
        role: USER_ROLES.TEACHER,
        targetSectionId: "sec-1",
        assignedSectionIds: [],
      })
    ).toBe(false);

    // Assigned teacher accesses only assigned sections
    expect(
      isSectionAccessible({
        role: USER_ROLES.TEACHER,
        targetSectionId: "sec-1",
        assignedSectionIds: ["sec-1", "sec-2"],
      })
    ).toBe(true);

    expect(
      isSectionAccessible({
        role: USER_ROLES.TEACHER,
        targetSectionId: "sec-3",
        assignedSectionIds: ["sec-1", "sec-2"],
      })
    ).toBe(false);

    // Students never have section-level staff access
    expect(
      isSectionAccessible({
        role: USER_ROLES.STUDENT,
        targetSectionId: "sec-1",
        assignedSectionIds: ["sec-1"],
      })
    ).toBe(false);
  });
});

describe("Stage 2 — Authentication & Profile Security", () => {
  it("routes each role to its dedicated dashboard path", () => {
    expect(getRoleDashboardPath(USER_ROLES.ADMIN)).toBe("/dashboard/admin");
    expect(getRoleDashboardPath(USER_ROLES.TEACHER)).toBe("/dashboard/teacher");
    expect(getRoleDashboardPath(USER_ROLES.STUDENT)).toBe("/dashboard/student");
  });

  it("validates login, password recovery, and strong password reset inputs", () => {
    expect(
      loginSchema.safeParse({ email: "admin@school.edu.np", password: "secret" }).success
    ).toBe(true);
    expect(
      loginSchema.safeParse({ email: "not-an-email", password: "" }).success
    ).toBe(false);

    expect(
      forgotPasswordSchema.safeParse({ email: "user@school.edu.np" }).success
    ).toBe(true);

    expect(
      resetPasswordSchema.safeParse({
        password: "StrongPassword1",
        confirmPassword: "StrongPassword1",
      }).success
    ).toBe(true);

    expect(
      resetPasswordSchema.safeParse({
        password: "weak",
        confirmPassword: "weak",
      }).success
    ).toBe(false);

    expect(
      resetPasswordSchema.safeParse({
        password: "StrongPassword1",
        confirmPassword: "DifferentPassword1",
      }).success
    ).toBe(false);
  });

  it("blocks open redirect URLs in auth callbacks", () => {
    expect(isSafeInternalRedirect("/dashboard")).toBe(true);
    expect(isSafeInternalRedirect("/reset-password")).toBe(true);
    expect(isSafeInternalRedirect("https://evil.example.com")).toBe(false);
    expect(isSafeInternalRedirect("//evil.example.com")).toBe(false);
    expect(isSafeInternalRedirect("/\\evil.example.com")).toBe(false);
    expect(isSafeInternalRedirect("")).toBe(false);
  });

  it("strips unauthorized fields like role and status from profile updates", () => {
    const parsed = updateProfileSchema.parse({
      fullName: "Rijan Shrestha",
      phone: "9800000000",
      bio: "Grade 10 student",
      role: "admin",
      status: "active",
    });

    expect(parsed.fullName).toBe("Rijan Shrestha");
    expect("role" in parsed).toBe(false);
    expect("status" in parsed).toBe(false);
  });
});

describe("Stage 3 — Academic Management Validation", () => {
  it("supports Nursery through Grade 12 standard classes", () => {
    expect(STANDARD_CLASSES).toHaveLength(15);
    expect(STANDARD_CLASSES[0]?.name).toBe("Nursery");
    expect(STANDARD_CLASSES[14]?.name).toBe("Grade 12");
  });

  it("rejects academic sessions where endDate precedes startDate", () => {
    expect(
      academicSessionSchema.safeParse({
        name: "2083 BS",
        startDate: "2026-04-14",
        endDate: "2027-04-13",
        isCurrent: true,
        provisionStandardClasses: true,
      }).success
    ).toBe(true);

    expect(
      academicSessionSchema.safeParse({
        name: "Invalid Session",
        startDate: "2026-05-01",
        endDate: "2026-04-01",
      }).success
    ).toBe(false);
  });

  it("validates class, section A-Z/custom, student, transfer, and teacher schemas", () => {
    const uuid = "11111111-1111-4111-8111-111111111111";

    expect(
      schoolClassSchema.safeParse({
        academicSessionId: uuid,
        name: "Grade 10",
        numericLevel: 10,
      }).success
    ).toBe(true);

    expect(sectionSchema.safeParse({ classId: uuid, name: "z" }).success).toBe(true);
    expect(sectionSchema.safeParse({ classId: uuid, name: "SCI_01" }).success).toBe(true);
    expect(sectionSchema.safeParse({ classId: uuid, name: "bad section!" }).success).toBe(
      false
    );

    expect(
      createStudentSchema.safeParse({
        fullName: "Aarav Thapa",
        email: "aarav@school.edu.np",
        password: "Password123",
        studentCode: "SRRL-2083-001",
        academicSessionId: uuid,
        classId: uuid,
        sectionId: uuid,
        rollNumber: 1,
      }).success
    ).toBe(true);

    expect(
      transferStudentSchema.safeParse({
        studentId: uuid,
        targetAcademicSessionId: uuid,
        targetClassId: uuid,
        targetSectionId: uuid,
        newRollNumber: 5,
        transitionType: "promoted",
      }).success
    ).toBe(true);

    expect(
      createTeacherSchema.safeParse({
        fullName: "Sita Sharma",
        email: "sita@school.edu.np",
        password: "Password123",
        employeeCode: "EMP-001",
      }).success
    ).toBe(true);

    expect(
      teacherAssignmentSchema.safeParse({
        teacherId: uuid,
        sectionId: uuid,
        isPrimaryClassTeacher: true,
      }).success
    ).toBe(true);
  });
});

describe("Stage 4 — Role-Based Dashboard Navigation Isolation", () => {
  it("exposes admin management routes only to admins", () => {
    const adminHrefs = ROLE_NAV_ITEMS.admin.map((i) => i.href);
    const teacherHrefs = ROLE_NAV_ITEMS.teacher.map((i) => i.href);
    const studentHrefs = ROLE_NAV_ITEMS.student.map((i) => i.href);

    expect(adminHrefs).toContain("/teachers");
    expect(adminHrefs).toContain("/academics/sessions");
    expect(adminHrefs).toContain("/settings");

    expect(teacherHrefs).not.toContain("/teachers");
    expect(teacherHrefs).not.toContain("/academics/sessions");
    expect(teacherHrefs).not.toContain("/settings");
    expect(teacherHrefs).toContain("/dashboard/teacher");

    expect(studentHrefs).not.toContain("/teachers");
    expect(studentHrefs).not.toContain("/students");
    expect(studentHrefs).not.toContain("/academics/classes");
    expect(studentHrefs).not.toContain("/settings");
    expect(studentHrefs).toEqual([
      "/dashboard/student",
      "/attendance",
      "/requests",
      "/biometrics",
      "/reports",
      "/notifications",
      "/profile",
    ]);
  });
});
