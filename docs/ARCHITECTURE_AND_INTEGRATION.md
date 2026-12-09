# AegisFace AI — Architecture & Integration Reference

**Institution:** Shree Ratna Rajya Laxmi Secondary School

---

## 1. System Architecture

AegisFace AI consists of two decoupled services:

1. **Main Web Application (`/`)** — Next.js 16 App Router, React 19, TypeScript (strict), Tailwind CSS v4, Drizzle ORM, Supabase (PostgreSQL 17, Auth, Storage), Zod.
   - System of record for authentication, RBAC, teacher section scoping, attendance rules, requests, notifications, reports, and audit logs.
2. **Facial Recognition Microservice (`face-service/`)** — Python FastAPI, OpenCV (`opencv-python-headless`), NumPy, Pillow, Cryptography (Fernet).
   - Stateless biometric processing: face detection, quality validation, multi-sample embedding extraction, versioned Fernet encryption, and candidate matching.
   - **Never** exposed directly to the browser; **never** persists raw webcam frames to disk or database.

---

## 2. Database Tables (20 Tables in `public`)

- **Identity:** `users`, `user_profiles`, `teachers`, `students`
- **Academics:** `academic_sessions`, `classes`, `sections`, `teacher_assignments`, `student_enrollments`
- **Attendance:** `attendance_schedules`, `attendance_sessions`, `attendance_records`, `attendance_requests`, `attendance_corrections`
- **Biometrics:** `biometric_consents`, `face_templates`
- **Governance & Support:** `notifications`, `holidays`, `audit_logs`, `system_settings`

All 20 tables enforce PostgreSQL Row Level Security (RLS), zero `anon` privileges, zero `authenticated` privileges on `face_templates`, and 7 recursion-free `SECURITY DEFINER` helpers (`SET search_path = public`).

---

## 3. Attendance Lifecycle (`Asia/Kathmandu`)

1. **Open Session:** Admin or assigned Teacher opens a daily `attendance_sessions` row for `(session_date, class_id, section_id)` with applicable `late_cutoff_time` (default `09:15` Nepal time or configured schedule/setting).
2. **Check-In (Facial Recognition or Manual):**
   - Check-in UTC timestamp converted to `Asia/Kathmandu` `HH:mm` and compared against `late_cutoff_time` → `present` (≤ cutoff) or `late` (> cutoff).
   - Duplicate check-ins on the same `(subject_user_id, attendance_date, academic_session_id)` are rejected without overwriting.
3. **Check-Out:** Atomic conditional `UPDATE ... WHERE id = $1 AND check_out_time IS NULL` validates `check_out_time >= check_in_time` and records `duration_minutes`.
4. **Close Session:** Inside a single database transaction, marks `attendance_sessions.status = 'closed'` and inserts `absent` (`verification_method = 'session_close_auto'`) only for active enrolled students in that section who do not yet have an attendance record (preserving `present`, `late`, and `excused`).
5. **Requests & Corrections:** Separate `attendance_requests` (`pending | approved | rejected`) never silently overwrite official records. Approving a request or performing a manual override writes an immutable `attendance_corrections` row and `audit_logs` entry.

---

## 4. Service-to-Service Biometric Security

- **Authentication:** Every Next.js → FastAPI request carries:
  - `X-Aegis-Timestamp`: Unix epoch seconds (rejected if > 30s drift to block replay attacks).
  - `X-Aegis-Signature`: `HMAC-SHA256(FACE_SERVICE_SHARED_SECRET, "${timestamp}.${rawBody}")`, verified in constant time (`hmac.compare_digest`).
- **Biometric Encryption:** Embeddings are JSON-serialized, SHA-256 hashed (`template_hash`), and encrypted with Fernet (`v1:<token>`) using `BIOMETRIC_ENCRYPTION_KEY` stored strictly outside PostgreSQL.
- **Consent Withdrawal:** Withdrawing consent or enabling `alternative_attendance_only` deletes `face_templates` inside the same database transaction and logs `BIOMETRIC_CONSENT_WITHDRAWN` + `FACE_TEMPLATE_DELETED`.

---

## 5. Application Routes & API Endpoints

### Next.js Portal Pages
- Public/Auth: `/`, `/login`, `/forgot-password`, `/reset-password`, `/auth/callback`
- Dashboards: `/dashboard`, `/dashboard/admin`, `/dashboard/teacher`, `/dashboard/student`
- Academics: `/academics/sessions`, `/academics/classes`, `/students`, `/teachers`
- Attendance & Biometrics: `/attendance`, `/attendance/live`, `/biometrics`
- Requests & Reports: `/requests`, `/reports`
- Account & Governance: `/notifications`, `/profile`, `/settings`

### Next.js API Routes
- `GET /api/health` — Application & timezone health
- `GET /api/avatar/[userId]` — RBAC-protected private avatar streaming (`Cache-Control: private, no-store`)
- `POST /api/face/detect` — Authenticated staff proxy to FastAPI `/v1/detect`
- `POST /api/face/recognize` — Scoped staff proxy to FastAPI `/v1/recognize` + atomic check-in
- `GET /api/exports/attendance` — RBAC-protected formula-safe CSV attendance export

### Python FastAPI Service (`face-service/`)
- `GET /health` — Service health & model readiness
- `POST /v1/detect` — Face detection, bounding boxes & image quality checks
- `POST /v1/enroll` — Multi-sample feature extraction & encrypted template generation
- `POST /v1/recognize` — Candidate template decryption in memory & scoped face matching
