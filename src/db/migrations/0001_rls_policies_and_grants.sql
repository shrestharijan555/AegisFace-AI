-- ==============================================================================
-- AegisFace AI — Row Level Security (RLS), Constraints, Partial Uniqueness & Grants
-- Registered in Drizzle migration journal (0001_rls_policies_and_grants).
-- Non-destructive, idempotent, recursion-free security migration.
-- ==============================================================================

-- 1. Partial unique indexes & additive constraints
CREATE UNIQUE INDEX IF NOT EXISTS "uq_teacher_assignments_active_pair"
  ON "public"."teacher_assignments" ("teacher_id", "section_id")
  WHERE "is_active" = true;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_student_enrollments_active_student_session"
  ON "public"."student_enrollments" ("student_id", "academic_session_id")
  WHERE "status" = 'active';--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_student_enrollments_active_roll_in_section"
  ON "public"."student_enrollments" ("class_id", "section_id", "roll_number", "academic_session_id")
  WHERE "status" = 'active';--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_academic_sessions_single_current"
  ON "public"."academic_sessions" ("is_current")
  WHERE "is_current" = true;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_attendance_requests_pending_daily"
  ON "public"."attendance_requests" ("subject_user_id", "attendance_date")
  WHERE "status" = 'pending';--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "uq_users_email_lower"
  ON "public"."users" (lower("email"));--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_student_enrollment_dates'
      AND conrelid = 'public.student_enrollments'::regclass
  ) THEN
    ALTER TABLE "public"."student_enrollments"
      ADD CONSTRAINT "chk_student_enrollment_dates"
      CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");
  END IF;
END $$;--> statement-breakpoint

-- 2. Recursion-free SECURITY DEFINER helper functions (fixed search_path = public)
CREATE OR REPLACE FUNCTION "public"."current_app_user_id"()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id
  FROM public.users
  WHERE supabase_auth_id = auth.uid()
    AND status = 'active'
  LIMIT 1;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."current_app_role"()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role
  FROM public.users
  WHERE supabase_auth_id = auth.uid()
    AND status = 'active'
  LIMIT 1;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."teacher_has_section_access"(target_section_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.teachers t
    JOIN public.users u ON u.id = t.user_id
    WHERE u.supabase_auth_id = auth.uid()
      AND u.status = 'active'
      AND u.role = 'teacher'
      AND t.is_active = true
      AND (
        EXISTS (
          SELECT 1
          FROM public.teacher_assignments ta
          JOIN public.sections s ON s.id = ta.section_id
          WHERE ta.teacher_id = t.id
            AND ta.section_id = target_section_id
            AND ta.is_active = true
            AND s.is_active = true
        )
        OR EXISTS (
          SELECT 1
          FROM public.sections s
          WHERE s.id = target_section_id
            AND s.class_teacher_id = t.id
            AND s.is_active = true
        )
      )
  );
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."is_current_student"(target_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students st
    JOIN public.users u ON u.id = st.user_id
    WHERE st.id = target_student_id
      AND u.supabase_auth_id = auth.uid()
      AND u.status = 'active'
  );
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."teacher_has_student_access"(target_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.student_enrollments se
    WHERE se.student_id = target_student_id
      AND se.status = 'active'
      AND public.teacher_has_section_access(se.section_id)
  );
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."student_has_section_enrollment"(target_section_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.student_enrollments se
    JOIN public.students st ON st.id = se.student_id
    JOIN public.users u ON u.id = st.user_id
    WHERE se.section_id = target_section_id
      AND u.supabase_auth_id = auth.uid()
      AND u.status = 'active'
  );
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION "public"."can_view_attendance_record"(target_record_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.attendance_records ar
    WHERE ar.id = target_record_id
      AND (
        public.current_app_role() = 'admin'
        OR ar.subject_user_id = public.current_app_user_id()
        OR (
          public.current_app_role() = 'teacher'
          AND ar.subject_type = 'student'
          AND ar.section_id IS NOT NULL
          AND public.teacher_has_section_access(ar.section_id)
        )
      )
  );
$$;--> statement-breakpoint

-- 3. Restrict EXECUTE on all SECURITY DEFINER functions (revoke PUBLIC & anon; grant authenticated)
REVOKE ALL ON FUNCTION "public"."current_app_user_id"() FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."current_app_user_id"() TO authenticated;--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."current_app_role"() FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."current_app_role"() TO authenticated;--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."teacher_has_section_access"(uuid) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."teacher_has_section_access"(uuid) TO authenticated;--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."is_current_student"(uuid) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."is_current_student"(uuid) TO authenticated;--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."teacher_has_student_access"(uuid) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."teacher_has_student_access"(uuid) TO authenticated;--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."student_has_section_enrollment"(uuid) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."student_has_section_enrollment"(uuid) TO authenticated;--> statement-breakpoint

REVOKE ALL ON FUNCTION "public"."can_view_attendance_record"(uuid) FROM PUBLIC, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."can_view_attendance_record"(uuid) TO authenticated;--> statement-breakpoint

-- 4. Enable RLS on all 20 AegisFace AI tables
ALTER TABLE "public"."users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."user_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."teachers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."students" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."academic_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."classes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."sections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."teacher_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."student_enrollments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."attendance_schedules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."attendance_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."attendance_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."attendance_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."attendance_corrections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."biometric_consents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."face_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."notifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."holidays" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "public"."system_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- 5. Explicit table-level revocations (never touches unrelated public schema objects)
REVOKE ALL ON TABLE "public"."users" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."user_profiles" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."teachers" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."students" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."academic_sessions" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."classes" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."sections" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."teacher_assignments" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."student_enrollments" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."attendance_schedules" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."attendance_sessions" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."attendance_records" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."attendance_requests" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."attendance_corrections" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."biometric_consents" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."face_templates" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."notifications" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."holidays" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."audit_logs" FROM anon;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."system_settings" FROM anon;--> statement-breakpoint

-- Lock down face_templates completely from browser-authenticated queries
REVOKE ALL ON TABLE "public"."face_templates" FROM authenticated;--> statement-breakpoint

-- Revoke direct write privileges on server-managed tables from authenticated
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."users" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."teachers" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."students" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."academic_sessions" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."classes" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."sections" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."teacher_assignments" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."student_enrollments" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."attendance_schedules" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."attendance_sessions" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."attendance_records" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."attendance_requests" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."attendance_corrections" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."biometric_consents" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."holidays" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."audit_logs" FROM authenticated;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."system_settings" FROM authenticated;--> statement-breakpoint

-- Column-level UPDATE grants for notifications (read-state only) & user_profiles (personal fields only)
REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."notifications" FROM authenticated;--> statement-breakpoint
GRANT UPDATE (is_read, read_at) ON TABLE "public"."notifications" TO authenticated;--> statement-breakpoint

REVOKE INSERT, UPDATE, DELETE ON TABLE "public"."user_profiles" FROM authenticated;--> statement-breakpoint
GRANT UPDATE (phone, bio, date_of_birth, gender, address, emergency_contact_name, emergency_contact_phone, updated_at)
  ON TABLE "public"."user_profiles" TO authenticated;--> statement-breakpoint

-- 6. Idempotent, recursion-free RLS policies
DROP POLICY IF EXISTS "users_self_or_admin_select" ON "public"."users";--> statement-breakpoint
CREATE POLICY "users_self_or_admin_select" ON "public"."users"
  FOR SELECT TO authenticated
  USING (id = public.current_app_user_id() OR public.current_app_role() = 'admin');--> statement-breakpoint

DROP POLICY IF EXISTS "profiles_self_or_admin_select" ON "public"."user_profiles";--> statement-breakpoint
CREATE POLICY "profiles_self_or_admin_select" ON "public"."user_profiles"
  FOR SELECT TO authenticated
  USING (user_id = public.current_app_user_id() OR public.current_app_role() = 'admin');--> statement-breakpoint

DROP POLICY IF EXISTS "profiles_self_update" ON "public"."user_profiles";--> statement-breakpoint
CREATE POLICY "profiles_self_update" ON "public"."user_profiles"
  FOR UPDATE TO authenticated
  USING (user_id = public.current_app_user_id())
  WITH CHECK (user_id = public.current_app_user_id());--> statement-breakpoint

DROP POLICY IF EXISTS "teachers_self_or_admin_select" ON "public"."teachers";--> statement-breakpoint
CREATE POLICY "teachers_self_or_admin_select" ON "public"."teachers"
  FOR SELECT TO authenticated
  USING (user_id = public.current_app_user_id() OR public.current_app_role() = 'admin');--> statement-breakpoint

-- Recursion-free students policy (delegates section check to SECURITY DEFINER helper)
DROP POLICY IF EXISTS "students_scoped_select" ON "public"."students";--> statement-breakpoint
CREATE POLICY "students_scoped_select" ON "public"."students"
  FOR SELECT TO authenticated
  USING (
    user_id = public.current_app_user_id()
    OR public.current_app_role() = 'admin'
    OR (
      public.current_app_role() = 'teacher'
      AND public.teacher_has_student_access(id)
    )
  );--> statement-breakpoint

DROP POLICY IF EXISTS "academic_sessions_auth_select" ON "public"."academic_sessions";--> statement-breakpoint
CREATE POLICY "academic_sessions_auth_select" ON "public"."academic_sessions"
  FOR SELECT TO authenticated
  USING (public.current_app_user_id() IS NOT NULL);--> statement-breakpoint

DROP POLICY IF EXISTS "classes_auth_select" ON "public"."classes";--> statement-breakpoint
CREATE POLICY "classes_auth_select" ON "public"."classes"
  FOR SELECT TO authenticated
  USING (public.current_app_user_id() IS NOT NULL);--> statement-breakpoint

-- Recursion-free sections policy (delegates student enrollment check to SECURITY DEFINER helper)
DROP POLICY IF EXISTS "sections_scoped_select" ON "public"."sections";--> statement-breakpoint
CREATE POLICY "sections_scoped_select" ON "public"."sections"
  FOR SELECT TO authenticated
  USING (
    public.current_app_role() = 'admin'
    OR (public.current_app_role() = 'teacher' AND public.teacher_has_section_access(id))
    OR public.student_has_section_enrollment(id)
  );--> statement-breakpoint

DROP POLICY IF EXISTS "teacher_assignments_scoped_select" ON "public"."teacher_assignments";--> statement-breakpoint
CREATE POLICY "teacher_assignments_scoped_select" ON "public"."teacher_assignments"
  FOR SELECT TO authenticated
  USING (
    public.current_app_role() = 'admin'
    OR EXISTS (
      SELECT 1
      FROM public.teachers t
      WHERE t.id = teacher_assignments.teacher_id
        AND t.user_id = public.current_app_user_id()
    )
  );--> statement-breakpoint

-- Recursion-free student_enrollments policy (delegates student ownership to SECURITY DEFINER helper)
DROP POLICY IF EXISTS "student_enrollments_scoped_select" ON "public"."student_enrollments";--> statement-breakpoint
CREATE POLICY "student_enrollments_scoped_select" ON "public"."student_enrollments"
  FOR SELECT TO authenticated
  USING (
    public.current_app_role() = 'admin'
    OR (public.current_app_role() = 'teacher' AND public.teacher_has_section_access(section_id))
    OR public.is_current_student(student_id)
  );--> statement-breakpoint

DROP POLICY IF EXISTS "attendance_sessions_scoped_select" ON "public"."attendance_sessions";--> statement-breakpoint
CREATE POLICY "attendance_sessions_scoped_select" ON "public"."attendance_sessions"
  FOR SELECT TO authenticated
  USING (
    public.current_app_role() = 'admin'
    OR (public.current_app_role() = 'teacher' AND public.teacher_has_section_access(section_id))
  );--> statement-breakpoint

DROP POLICY IF EXISTS "attendance_records_scoped_select" ON "public"."attendance_records";--> statement-breakpoint
CREATE POLICY "attendance_records_scoped_select" ON "public"."attendance_records"
  FOR SELECT TO authenticated
  USING (
    subject_user_id = public.current_app_user_id()
    OR public.current_app_role() = 'admin'
    OR (
      public.current_app_role() = 'teacher'
      AND subject_type = 'student'
      AND section_id IS NOT NULL
      AND public.teacher_has_section_access(section_id)
    )
  );--> statement-breakpoint

DROP POLICY IF EXISTS "attendance_requests_scoped_select" ON "public"."attendance_requests";--> statement-breakpoint
CREATE POLICY "attendance_requests_scoped_select" ON "public"."attendance_requests"
  FOR SELECT TO authenticated
  USING (
    subject_user_id = public.current_app_user_id()
    OR public.current_app_role() = 'admin'
    OR (
      public.current_app_role() = 'teacher'
      AND subject_type = 'student'
      AND section_id IS NOT NULL
      AND public.teacher_has_section_access(section_id)
    )
  );--> statement-breakpoint

DROP POLICY IF EXISTS "attendance_corrections_scoped_select" ON "public"."attendance_corrections";--> statement-breakpoint
CREATE POLICY "attendance_corrections_scoped_select" ON "public"."attendance_corrections"
  FOR SELECT TO authenticated
  USING (public.can_view_attendance_record(attendance_record_id));--> statement-breakpoint

DROP POLICY IF EXISTS "biometric_consents_self_or_admin_select" ON "public"."biometric_consents";--> statement-breakpoint
CREATE POLICY "biometric_consents_self_or_admin_select" ON "public"."biometric_consents"
  FOR SELECT TO authenticated
  USING (user_id = public.current_app_user_id() OR public.current_app_role() = 'admin');--> statement-breakpoint

DROP POLICY IF EXISTS "notifications_recipient_select" ON "public"."notifications";--> statement-breakpoint
CREATE POLICY "notifications_recipient_select" ON "public"."notifications"
  FOR SELECT TO authenticated
  USING (recipient_user_id = public.current_app_user_id());--> statement-breakpoint

DROP POLICY IF EXISTS "notifications_recipient_update" ON "public"."notifications";--> statement-breakpoint
CREATE POLICY "notifications_recipient_update" ON "public"."notifications"
  FOR UPDATE TO authenticated
  USING (recipient_user_id = public.current_app_user_id())
  WITH CHECK (recipient_user_id = public.current_app_user_id());--> statement-breakpoint

DROP POLICY IF EXISTS "holidays_auth_select" ON "public"."holidays";--> statement-breakpoint
CREATE POLICY "holidays_auth_select" ON "public"."holidays"
  FOR SELECT TO authenticated
  USING (public.current_app_user_id() IS NOT NULL);--> statement-breakpoint

DROP POLICY IF EXISTS "attendance_schedules_auth_select" ON "public"."attendance_schedules";--> statement-breakpoint
CREATE POLICY "attendance_schedules_auth_select" ON "public"."attendance_schedules"
  FOR SELECT TO authenticated
  USING (public.current_app_user_id() IS NOT NULL);--> statement-breakpoint

DROP POLICY IF EXISTS "audit_logs_admin_select" ON "public"."audit_logs";--> statement-breakpoint
CREATE POLICY "audit_logs_admin_select" ON "public"."audit_logs"
  FOR SELECT TO authenticated
  USING (public.current_app_role() = 'admin');
