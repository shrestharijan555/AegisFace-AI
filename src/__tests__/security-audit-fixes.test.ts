import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { USER_ROLES } from "@/config/roles";
import {
  AVATAR_STORAGE_PREFIX,
  buildAvatarStoragePath,
  canAccessUserAvatar,
  detectImageMimeFromBytes,
  extractAvatarStoragePath,
} from "@/lib/profile/image-validation";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "src/db/migrations");
const JOURNAL_PATH = path.join(MIGRATIONS_DIR, "meta/_journal.json");
const MIGRATION_0001_PATH = path.join(
  MIGRATIONS_DIR,
  "0001_rls_policies_and_grants.sql"
);
const STORAGE_SQL_PATH = path.resolve(
  process.cwd(),
  "src/db/supabase/storage_avatars_bucket.sql"
);

const ALL_20_TABLES = [
  "users",
  "user_profiles",
  "teachers",
  "students",
  "academic_sessions",
  "classes",
  "sections",
  "teacher_assignments",
  "student_enrollments",
  "attendance_schedules",
  "attendance_sessions",
  "attendance_records",
  "attendance_requests",
  "attendance_corrections",
  "biometric_consents",
  "face_templates",
  "notifications",
  "holidays",
  "audit_logs",
  "system_settings",
] as const;

const SECURITY_DEFINER_FUNCTIONS = [
  '"public"."current_app_user_id"()',
  '"public"."current_app_role"()',
  '"public"."teacher_has_section_access"(uuid)',
  '"public"."is_current_student"(uuid)',
  '"public"."teacher_has_student_access"(uuid)',
  '"public"."student_has_section_enrollment"(uuid)',
  '"public"."can_view_attendance_record"(uuid)',
] as const;

describe("Pre-Migration Audit Fixes — Drizzle Migration Journal & Ordering", () => {
  it("registers only 0000 and 0001 in _journal.json in valid sequential order (0002 decoupled)", () => {
    const journal = JSON.parse(fs.readFileSync(JOURNAL_PATH, "utf8")) as {
      version: string;
      dialect: string;
      entries: Array<{
        idx: number;
        version: string;
        when: number;
        tag: string;
        breakpoints: boolean;
      }>;
    };

    expect(journal.dialect).toBe("postgresql");
    expect(journal.entries).toHaveLength(2);
    expect(journal.entries.map((e) => e.tag)).toEqual([
      "0000_initial_schema",
      "0001_rls_policies_and_grants",
    ]);

    for (let i = 0; i < journal.entries.length; i++) {
      const entry = journal.entries[i]!;
      expect(entry.idx).toBe(i);
      expect(entry.breakpoints).toBe(true);
      const sqlFile = path.join(MIGRATIONS_DIR, `${entry.tag}.sql`);
      expect(fs.existsSync(sqlFile)).toBe(true);
      if (i > 0) {
        expect(entry.when).toBeGreaterThan(journal.entries[i - 1]!.when);
      }
    }

    expect(fs.existsSync(STORAGE_SQL_PATH)).toBe(true);
    expect(
      fs.existsSync(path.join(MIGRATIONS_DIR, "0002_storage_avatars_bucket.sql"))
    ).toBe(false);
  });

  it("ensures 0001 and storage SQL contain valid statements and no destructive DDL", () => {
    const sql1 = fs.readFileSync(MIGRATION_0001_PATH, "utf8");
    const sql2 = fs.readFileSync(STORAGE_SQL_PATH, "utf8");

    expect(sql1).toContain("--> statement-breakpoint");
    expect(sql2).toContain("--> statement-breakpoint");

    for (const sqlText of [sql1, sql2]) {
      expect(sqlText).not.toMatch(/\bDROP\s+TABLE\b/i);
      expect(sqlText).not.toMatch(/\bTRUNCATE\b/i);
      expect(sqlText).not.toMatch(/\bDELETE\s+FROM\b/i);
    }
  });
});

describe("Pre-Migration Audit Fixes — RLS Recursion, Grants & Idempotency", () => {
  const sql1 = fs.readFileSync(MIGRATION_0001_PATH, "utf8");
  const sql2 = fs.readFileSync(STORAGE_SQL_PATH, "utf8");

  it("eliminates mutual RLS recursion across students, student_enrollments, and sections", () => {
    const studentsPolicy = sql1.match(
      /CREATE POLICY "students_scoped_select"[\s\S]*?;/
    )?.[0];
    const enrollmentsPolicy = sql1.match(
      /CREATE POLICY "student_enrollments_scoped_select"[\s\S]*?;/
    )?.[0];
    const sectionsPolicy = sql1.match(
      /CREATE POLICY "sections_scoped_select"[\s\S]*?;/
    )?.[0];

    expect(studentsPolicy).toBeDefined();
    expect(studentsPolicy).toContain("public.teacher_has_student_access(id)");
    expect(studentsPolicy).not.toContain("student_enrollments");

    expect(enrollmentsPolicy).toBeDefined();
    expect(enrollmentsPolicy).toContain("public.is_current_student(student_id)");
    expect(enrollmentsPolicy).not.toContain("FROM public.students");

    expect(sectionsPolicy).toBeDefined();
    expect(sectionsPolicy).toContain("public.student_has_section_enrollment(id)");
    expect(sectionsPolicy).not.toContain("student_enrollments");
    expect(sectionsPolicy).not.toContain("FROM public.students");
  });

  it("enforces fixed search_path and explicit PUBLIC/anon EXECUTE revocations on all SECURITY DEFINER functions", () => {
    const definerCount = (sql1.match(/^\s*SECURITY DEFINER\s*$/gm) ?? []).length;
    const searchPathCount = (sql1.match(/^\s*SET search_path = public\s*$/gm) ?? []).length;
    expect(definerCount).toBe(SECURITY_DEFINER_FUNCTIONS.length);
    expect(searchPathCount).toBe(SECURITY_DEFINER_FUNCTIONS.length);

    for (const fnSig of SECURITY_DEFINER_FUNCTIONS) {
      expect(sql1).toContain(`REVOKE ALL ON FUNCTION ${fnSig} FROM PUBLIC, anon;`);
      expect(sql1).toContain(`GRANT EXECUTE ON FUNCTION ${fnSig} TO authenticated;`);
    }
  });

  it("revokes anon explicitly on all 20 tables without touching unrelated public schema objects", () => {
    expect(sql1).not.toContain("REVOKE ALL ON ALL TABLES IN SCHEMA public");
    for (const table of ALL_20_TABLES) {
      expect(sql1).toContain(`ALTER TABLE "public"."${table}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql1).toContain(`REVOKE ALL ON TABLE "public"."${table}" FROM anon;`);
    }
    expect(sql1).toContain('REVOKE ALL ON TABLE "public"."face_templates" FROM authenticated;');
  });

  it("restricts authenticated UPDATE grants to allowed columns on notifications and user_profiles", () => {
    expect(sql1).toContain(
      'GRANT UPDATE (is_read, read_at) ON TABLE "public"."notifications" TO authenticated;'
    );
    expect(sql1).toContain(
      'GRANT UPDATE (phone, bio, date_of_birth, gender, address, emergency_contact_name, emergency_contact_phone, updated_at)'
    );
  });

  it("makes every CREATE POLICY statement safely repeatable via DROP POLICY IF EXISTS", () => {
    for (const sqlText of [sql1, sql2]) {
      const policies = [...sqlText.matchAll(/CREATE POLICY "([^"]+)" ON ([^\n]+)/g)];
      expect(policies.length).toBeGreaterThan(0);
      for (const match of policies) {
        const policyName = match[1]!;
        const tableRef = match[2]!.trim();
        expect(sqlText).toContain(`DROP POLICY IF EXISTS "${policyName}" ON ${tableRef};`);
      }
    }
  });

  it("adds pending attendance request uniqueness, lowercase email index, and enrollment date check", () => {
    expect(sql1).toContain("uq_attendance_requests_pending_daily");
    expect(sql1).toContain("uq_users_email_lower");
    expect(sql1).toContain("chk_student_enrollment_dates");
    expect(sql1).toContain('CREATE POLICY "attendance_sessions_scoped_select"');
    expect(sql1).toContain('CREATE POLICY "attendance_corrections_scoped_select"');
  });

  it("configures avatars Storage bucket as private with auth.uid() folder ownership and active-user check", () => {
    expect(sql2).toContain("'avatars'");
    expect(sql2).toContain("false");
    expect(sql2).toContain("2097152");
    expect(sql2).toContain("(storage.foldername(name))[1] = auth.uid()::text");

    const selectPolicy = sql2.match(
      /CREATE POLICY "avatars_self_or_admin_select"[\s\S]*?;/
    )?.[0];
    expect(selectPolicy).toBeDefined();
    expect(selectPolicy).toContain("public.current_app_user_id() IS NOT NULL");
    expect(selectPolicy).toContain("public.current_app_role() = 'admin'");
  });

  it("enforces teacher student-only attendance privacy, active section check, and no-store avatar caching", () => {
    const attendancePolicy = sql1.match(
      /CREATE POLICY "attendance_records_scoped_select"[\s\S]*?;/
    )?.[0];
    expect(attendancePolicy).toBeDefined();
    expect(attendancePolicy).toContain("subject_type = 'student'");

    const canViewFn = sql1.match(
      /CREATE OR REPLACE FUNCTION "public"\."can_view_attendance_record"[\s\S]*?\$\$;/
    )?.[0];
    expect(canViewFn).toBeDefined();
    expect(canViewFn).toContain("ar.subject_type = 'student'");

    const teacherSectionFn = sql1.match(
      /CREATE OR REPLACE FUNCTION "public"\."teacher_has_section_access"[\s\S]*?\$\$;/
    )?.[0];
    expect(teacherSectionFn).toBeDefined();
    expect(teacherSectionFn).toContain("JOIN public.sections s ON s.id = ta.section_id");
    expect(teacherSectionFn).toContain("AND s.is_active = true");

    const avatarRouteSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/api/avatar/[userId]/route.ts"),
      "utf8"
    );
    expect(avatarRouteSource).toContain('"Cache-Control": "private, no-store"');
    expect(avatarRouteSource).not.toContain("max-age=60");
  });
});

describe("Pre-Migration Audit Fixes — Avatar Magic-Byte Validation & Ownership", () => {
  it("accepts genuine JPEG, PNG, and WebP magic bytes", () => {
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);

    expect(detectImageMimeFromBytes(jpeg)).toEqual({ mime: "image/jpeg", ext: "jpg" });
    expect(detectImageMimeFromBytes(png)).toEqual({ mime: "image/png", ext: "png" });
    expect(detectImageMimeFromBytes(webp)).toEqual({ mime: "image/webp", ext: "webp" });
  });

  it("rejects spoofed MIME payloads (HTML/SVG/text masquerading as image)", () => {
    const svgPayload = new TextEncoder().encode("<svg onload=alert(1)></svg>");
    const htmlPayload = new TextEncoder().encode("<html><body>spoofed</body></html>");
    const shortPayload = new Uint8Array([0xff, 0xd8]);

    expect(detectImageMimeFromBytes(svgPayload)).toBeNull();
    expect(detectImageMimeFromBytes(htmlPayload)).toBeNull();
    expect(detectImageMimeFromBytes(shortPayload)).toBeNull();
  });

  it("enforces Supabase Auth UUID folder prefix and rejects path traversal", () => {
    const authUid = "11111111-2222-4333-8444-555555555555";
    const storagePath = buildAvatarStoragePath(authUid, "png");
    expect(storagePath.startsWith(`${authUid}/`)).toBe(true);
    expect(storagePath.endsWith(".png")).toBe(true);

    expect(() => buildAvatarStoragePath("../other-user", "jpg")).toThrow();
    expect(extractAvatarStoragePath(`${AVATAR_STORAGE_PREFIX}${storagePath}`)).toBe(
      storagePath
    );
    expect(extractAvatarStoragePath(`${AVATAR_STORAGE_PREFIX}../escape.jpg`)).toBeNull();
    expect(extractAvatarStoragePath("https://public.example.com/pic.jpg")).toBeNull();
  });

  it("enforces RBAC on protected avatar delivery", () => {
    expect(
      canAccessUserAvatar({
        requesterUserId: "u-1",
        requesterRole: USER_ROLES.STUDENT,
        targetUserId: "u-1",
        targetStudentInAssignedSection: false,
      })
    ).toBe(true);

    expect(
      canAccessUserAvatar({
        requesterUserId: "u-1",
        requesterRole: USER_ROLES.STUDENT,
        targetUserId: "u-2",
        targetStudentInAssignedSection: false,
      })
    ).toBe(false);

    expect(
      canAccessUserAvatar({
        requesterUserId: "t-1",
        requesterRole: USER_ROLES.TEACHER,
        targetUserId: "s-1",
        targetStudentInAssignedSection: true,
      })
    ).toBe(true);

    expect(
      canAccessUserAvatar({
        requesterUserId: "t-1",
        requesterRole: USER_ROLES.TEACHER,
        targetUserId: "s-2",
        targetStudentInAssignedSection: false,
      })
    ).toBe(false);

    expect(
      canAccessUserAvatar({
        requesterUserId: "a-1",
        requesterRole: USER_ROLES.ADMIN,
        targetUserId: "s-2",
        targetStudentInAssignedSection: false,
      })
    ).toBe(true);
  });
});
