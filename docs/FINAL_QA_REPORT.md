# AegisFace AI — Final QA & Production-Readiness Report

**Institution:** Shree Ratna Rajya Laxmi Secondary School  
**Operating System:** macOS 26.1 (Build `25B78`)  
**Browser Tested:** Apple Safari 26.1 (`safaridriver` `21622.2.11.11.9`, W3C WebDriver)  
**Node / Next.js:** Node `v24.19.0`, Next.js `16.3.2` (production build `next start`)  
**Python Tested:** Python `3.9.6` (`face-service/.venv`, passes `6/6` Pytest); Homebrew Python `3.12.16` (`face-service/.venv312`) **BLOCKED** by macOS 26.1 `libexpat` symbol mismatch (see Section 4)

---

## 1. Automated & Live Integration Summary

| Check | Status | Actual Result |
|---|:---:|---|
| TypeScript (`npm run typecheck`) | **PASS** | `0` errors (`strict: true`, `noUncheckedIndexedAccess: true`) |
| ESLint (`npm run lint`) | **PASS** | `0` errors, `0` warnings |
| Vitest (`npm test`) | **PASS** | `61/61` tests passed across 7 suites (including `hosting-readiness.test.ts`, `qa-campaign-regressions.test.ts`, and `face-attendance-workflow.test.ts`) |
| Python Pytest (`face-service`) | **PASS** | `12/12` tests passed (on Python `3.9.6`, including `DEF-011`–`DEF-013`, `DEF-016`, and production missing-key rejection) |
| Next.js Production Build (`npm run build`) | **PASS** | `27/27` routes + `Proxy (Middleware)` compiled cleanly (after fixing `DEF-000` Tailwind/Turbopack scanner crash) |
| Live HTTP & Security Integration (`localhost:3000` + `127.0.0.1:8001`) | **PASS** | `23/23` checks passed (public pages, 13 protected portal redirects, 4 protected API `401`s, FastAPI `/health` + unsigned `401`) |
| Live Safari 26.1 WebDriver Browser QA | **PASS** | `17/17` public, auth-form, responsive, theme, and route-protection checks passed + post-fix Safari verification (`http://localhost:3000`, `/login`) |
| Client Bundle Secret Scan (`.next/static`) | **PASS** | `0` occurrences of `SUPABASE_SERVICE_ROLE_KEY`, `FACE_SERVICE_SHARED_SECRET`, `BIOMETRIC_ENCRYPTION_KEY`, or `sb_secret_` |
| Stage 2 Free Hosting Preparation | **PASS** | Vercel serverless DB pool (`max: 3`), Render cold-start timeouts (`10s`/`45s`), `maxDuration = 60` on `/api/face/*`, and root `render.yaml` verified (`61/61` Vitest, `12/12` Pytest, `next build` PASS) |

---

## 2. Browser UI Walkthrough Results (Safari 26.1)

### Public, Auth UI, Responsive & Theme Checks — **PASS (17/17)**
- **Landing Page (`1440×900`):** `PASS` — School branding (`Shree Ratna Rajya Laxmi Secondary School`) and AegisFace AI rendered cleanly.
- **Light & Dark Mode Toggle:** `PASS` — Clicking `button[aria-label="Toggle color theme"]` toggled `html.dark` (`false` → `true`) with readable zinc contrast in both themes.
- **Responsive Viewports:**
  - Desktop (`1440×900`): `PASS`
  - Tablet (`768×900`): `PASS` (`horizontalOverflow = false`)
  - Mobile (`390×844`): `PASS` (`horizontalOverflow = false`)
- **Login Form Interactions (`/login`):**
  - Show/Hide Password toggle: `PASS` (`input#password` flipped `password` → `text`).
  - Empty form submit validation: `PASS` (Zod validation messages rendered cleanly without crash).
- **Password Recovery Page (`/forgot-password`):** `PASS` — Rendered cleanly with non-enumerating recovery form.
- **Unauthenticated Route Protection in Safari:** `PASS (9/9)` — Navigating to `/dashboard/admin`, `/dashboard/teacher`, `/dashboard/student`, `/attendance`, `/attendance/live`, `/biometrics`, `/requests`, `/reports`, and `/settings` redirected to `/login`.

### Authenticated Role Walkthroughs

| Role | Status | Explanation |
|---|:---:|---|
| **Administrator** | **BLOCKED (Automated WebDriver) / MANUAL CHECKLIST** | Initial Admin account (`<admin-email>`) is verified in Supabase Auth + `public.users` and manually logged in by the user. Automated Safari WebDriver walkthrough is **BLOCKED** by Apple `safaridriver`'s glass-pane lock (taking manual control to enter credentials terminates the WebDriver session with `404: invalid session id`, and fresh `safaridriver` sessions use isolated cookie jars). User elected to run the guided manual Admin checklist in their logged-in Safari window without sharing credentials or generating magic-link tokens. |
| **Teacher** | **BLOCKED (Awaiting Action 3 Approval)** | Strict project rule prohibits creating live Supabase users without explicit approval. Teacher RBAC, section scoping, and navigation isolation are verified via unit tests and PostgreSQL RLS inspection; live authenticated browser walkthrough awaits explicit approval of the Action 3 staging test plan below. |
| **Student** | **BLOCKED (Awaiting Action 3 Approval)** | Same restriction: no disposable QA Student account was created. Student self-isolation, consent withdrawal, and read-only attendance rules are verified in unit tests and RLS policies; live authenticated browser walkthrough awaits explicit approval of Action 3. |

### Captured Safari 26.1 Screenshots (Artifact Evidence)
- `safari-home-light.png` (Desktop 1440px Light)
- `safari-home-dark.png` (Desktop 1440px Dark)
- `safari-home-mobile.png` (Mobile 390px)
- `safari-login.png` (Login validation state)
- `safari-forgot-password.png` (Password recovery UI)

---

## 3. Attendance Workflow Verification

| Workflow Aspect | Status | Evidence |
|---|:---:|---|
| Nepal Standard Time (`Asia/Kathmandu`) `09:15` cutoff & configurable cutoff | **PASS** | Verified in `phases6-11.test.ts` (`03:30 UTC = 09:15 NPT -> present`, `03:31 UTC = 09:16 NPT -> late`, configurable cutoff `09:30 -> present`). |
| Check-in/out duration & invalid checkout rejection | **PASS** | Verified in `phases6-11.test.ts` + DB check constraint `chk_attendance_checkout_after_checkin` + atomic `WHERE check_out_time IS NULL` in `recordCheckOutAction`. |
| Session open/close, atomic auto-absent, manual correction, request approval | **NOT TESTED LIVE (Unit + Schema Verified)** | Implemented with Drizzle transactions, `uq_attendance_sessions_daily`, `uq_attendance_records_subject_daily`, `uq_attendance_requests_pending_daily`, and `chk_attendance_request_no_self_review`. Requires approved staging test data (session + class + section + student + teacher) for live end-to-end DB execution. |

---

## 4. Python Version Compatibility

- **Docker Availability:** `docker not found` (unavailable on this Mac).
- **Homebrew Python 3.12 (`3.12.16`) Investigation:** **BLOCKED (macOS 26.1 `libexpat` Symbol Mismatch)**
  - Installed side-by-side at `/opt/homebrew/bin/python3.12` (system Python `3.9.6` untouched).
  - Reproduced deterministically: `/opt/homebrew/bin/python3.12 -c "import xml.parsers.expat"` fails with:
    `ImportError: dlopen(.../pyexpat.cpython-312-darwin.so): Symbol not found: _XML_SetAllocTrackerActivationThreshold — Expected in: /usr/lib/libexpat.1.dylib`.
  - `pyenv` is not installed (`pyenv: not installed`).
  - **Recommended Safe Solutions (Zero System Modifications):** Compile Python 3.12 from source via `pyenv` (`brew install pyenv && pyenv install 3.12.9`), upgrade macOS to `26.2+`, or run `face-service` in Docker `python:3.12-slim` in CI/production.
- **Working Local Test Runtime:** `face-service/.venv` (Python `3.9.6`) passes `6/6` Pytest tests cleanly.

---

## 5. Facial Recognition Safety Review & Honest Limitations

**Status: IMPLEMENTED & SAFETY-GATED — REQUIRES REAL-WORLD VALIDATION**

### Verified Implementation Controls
- **Recoverable Encrypted Feature Vectors (Not Irreversible Hashes):** Verified in `face-service/app/security.py` and `cv_pipeline.py` — `encrypt_embedding_payload()` encrypts canonical JSON `{ algorithm_version, vector }` using versioned Fernet (`v1:<token>`, AES-128-CBC + HMAC-SHA256 with unique random IV per call) and stores SHA-256 `template_hash` separately for integrity verification. `decrypt_embedding_payload()` recovers the full float vector strictly in memory during matching.
- **Unattended Auto-Marking Disabled by Default:** `ENABLE_AUTO_FACE_ATTENDANCE` defaults to `"false"` (`src/config/env.ts`, `src/app/api/face/recognize/route.ts`). Until consented real-camera FAR/FRR evaluation passes and the flag is explicitly enabled, even high-confidence matches route to `review_required` for teacher confirmation.
- **Consent Enforcement, Withdrawal & Deletion:** `enrollFaceTemplateAction` requires latest `biometric_consents.status === 'granted'`; `recordBiometricConsentAction` (`withdrawn` / `declined`) hard-deletes `face_templates` inside the same DB transaction and logs `BIOMETRIC_CONSENT_WITHDRAWN` + `FACE_TEMPLATE_DELETED_ON_CONSENT_WITHDRAWAL`.
- **Replay Protection & Duplicate Prevention:** Constant-time HMAC-SHA256 (`X-Aegis-Timestamp`, `X-Aegis-Signature`, 30s drift window) + `UNIQUE(subject_user_id, attendance_date, academic_session_id)` + `onConflictDoNothing()`.

### Implemented vs. Empirically Validated Matrix
| Capability | Implemented | Empirically Validated |
|---|:---:|:---:|
| OpenCV Haar detection, quality checks, multi-face rejection | Yes | Synthetic unit tests only |
| Recoverable Fernet (`v1:`) encryption + tamper rejection | Yes | Verified (`pytest`) |
| Consent withdrawal → transactional template deletion | Yes | Code & schema verified |
| Unattended `face_auto` safety gate (`default = false`) | Yes | Verified (`vitest`) |
| `aegis-lbphog-v1` FAR/FRR accuracy across lighting/pose/subjects | Yes (baseline) | **Not yet — requires consented real-camera evaluation** |

### Live Staging Database Discrepancy Investigation & Action 3 Preflight (Read-Only)
- **Verified Target Project:** `<staging-project-ref>` (`https://<staging-project-ref>.supabase.co`, PostgreSQL 17.12 via Session Pooler — isolated staging project).
- **Root Cause of Data Discrepancy (Verified via `public.audit_logs`):**
  1. `2026-12-09T06:32:45.853Z` — `ADMIN_BOOTSTRAP_CREATED`: Initial Admin (`<admin-user-id>`) created via `scripts/bootstrap-admin.ts`.
  2. `2026-12-09T06:42:49.906Z` — `AUTH_LOGIN_SUCCESS`: Admin signed into the web UI.
  3. `2026-12-09T06:46:06.482Z` — `ACADEMIC_SESSION_CREATED` (actor: `<admin-user-id>`): Admin created academic session **`2083 BS`** (`<existing-session-id>`, `is_current = true`, `2026-06-01` to `2027-06-01`). The UI's default class/section seeding option created all **15 classes** (`Nursery`, `LKG`, `UKG`, `Grade 1`–`Grade 12`) and **45 sections** (`A`, `B`, `C` per class) in that same transaction (`2026-12-09T06:46:06.482Z`).
  4. `2026-12-09T06:47:11.306Z` — `STUDENT_CREATED` (actor: `<admin-user-id>`): Admin created 1 student (`<existing-student-id>`, user `<existing-student-user-id>`, enrolled in **Grade 12, Section C, Roll #1**).
  5. `2026-12-09T06:47:22.166Z` → `06:47:32.458Z`: Admin logged out and that student account logged in (`AUTH_LOGIN_SUCCESS`).
- **Personal / Student Data Assessment:** The student account contains an email and full name; optional PII fields (`guardian_name`, `guardian_phone`, `phone`, `date_of_birth`, `bio`) are all `NULL`. Treat as user-owned staging data and **never modify or delete**.
- **Conflict Assessment:** **Zero conflicts** with proposed QA records, provided the QA academic session (`QA-TEST-2083`) is created with `is_current = false` (preserving `2083 BS` as the sole `is_current = true` session) and uses isolated identifiers (`QA Grade 10`, `QA-A`, `QA-B`, `QA-STD-*`, `@aegisface-qa.invalid`).
- **Cleanup Script Audit (`scripts/cleanup-staging-qa.ts`) — Hardened & Dry-Run Verified (Zero DB Mutations):**
  - **PASS (All 3 Gaps Resolved):**
    1. **Empty Manifest Protection:** Manifests with `0` total UUIDs across all 16 entity categories hard-fail (`exit 1`) before any DB access.
    2. **UUID Existence, Duplicate/Ambiguity, Relationship & Ownership Verification:** Rejects duplicate UUIDs within a category, ambiguous UUIDs across categories, unknown JSON keys (`.strict()`), mismatched `userIds`/`authUserIds` counts, missing DB/Auth UUIDs, broken parent-child relationships across all 16 entity types, `is_current = true` sessions, non-`QA-` sessions, and non-`@aegisface-qa.invalid` users. All deletions remain strictly UUID-scoped (`inArray(id, ...)`).
    3. **Explicit Protected Staging Safeguards:** Loads protected staging Admin + existing school UUIDs and target `projectRef` from a gitignored local configuration file (`.staging-protected-ids.json`), verifies target Supabase URL matches `projectRef` before any cleanup, and enforces the DB `role = 'admin'` check.
  - **Dry-Run Verification Results:** Empty manifest (`EXIT=1`), duplicate UUID (`EXIT=1`), Admin UUID (`EXIT=1`), existing school-data UUID (`EXIT=1`), missing live DB UUID (`EXIT=1`), valid synthetic QA manifest dry-run (`PASS`), non-QA ownership rejection (`PASS`), `npm run typecheck` (`PASS`), `npm run lint` (`PASS`), live DB row counts unchanged (`users=2, academic_sessions=1, classes=15, sections=45, students=1, student_enrollments=1, audit_logs=9`).
- **Verified Next.js App Router Admin Route Paths (`src/app/(portal)/`):**
  - `/dashboard/admin`, `/academics/sessions`, `/academics/classes` (includes section management), `/students`, `/teachers` (includes teacher section assignments), `/attendance`, `/attendance/live`, `/biometrics`, `/requests`, `/reports`, `/settings`, `/notifications`, `/profile`.
  - *(Corrected from earlier draft which inaccurately listed `/academic/sessions`, `/academic/sections`, and `/academic/assignments`.)*
- **Proposed Disposable Staging Records (Pending Action 3 Approval):**
  1. 1 isolated QA academic session (`QA-TEST-2083`, `is_current = false`) with 1 class (`QA Grade 10`) and 2 sections (`QA-A`, `QA-B`).
  2. **Teacher A** (assigned strictly to `QA-A`) — verify access to `QA-A` students/attendance/requests and **403/empty denial** on `QA-B` URLs/actions + self-approval block.
  3. **Student A** (enrolled in `QA-A`) — verify self-only dashboard/attendance/request/consent/withdrawal/profile and **403 denial** on Student B's avatar (`/api/avatar/<studentB>`) and records.
  4. **Student B** (enrolled in `QA-B`) — verify isolation from Teacher A and Student A.

### Minimum Controlled Evaluation Protocol Required Before Production Use
1. Recruit **≥ 20 consented adult volunteers** (never unconsented minors) with signed written evaluation consent.
2. Enroll 3–5 frontal samples per subject under normal classroom lighting.
3. Capture **≥ 200 genuine probe frames** (varied distance, slight pose, morning/afternoon lighting) and **≥ 200 impostor probe frames** (enrolled vs. non-enrolled subjects + printed/screen spoof attempts).
4. Measure **FAR (False Acceptance Rate)**, **FRR (False Rejection Rate)**, and **ROC/AUC** across candidate thresholds.
5. Target **FAR < 0.1%** for `auto_match_threshold` (with `review_threshold` routing borderline cases to teacher confirmation) and purge all evaluation templates immediately after testing.

---

## 6. Security Verification Summary

| Security Control | Status | Details |
|---|:---:|---|
| Unauthenticated route protection (9 portal routes) | **PASS** | Verified in both Safari 26.1 and HTTP (`307 -> /login`) |
| Unauthenticated API protection (`/api/exports/attendance`, `/api/face/*`, `/api/avatar/*`) | **PASS** | Verified `401 Unauthorized` |
| FastAPI HMAC-SHA256 service auth | **PASS** | Unsigned & expired requests return `401` (live + Pytest) |
| Client bundle secret isolation (`.next/static`) | **PASS** | `0` server secrets found in compiled browser JS |
| Database RLS & `face_templates` isolation | **PASS** | `20/20` tables RLS enabled; `anon` = `0` privs; `authenticated` `face_templates` = `0` privs |
| Private `avatars` Storage bucket & policies | **PASS** | Verified live (`public = false`, `2 MB`, `JPEG/PNG/WebP`, `6` policies) |

---

## 7. Remaining Blockers

1. **Authenticated Browser Walkthrough (Admin / Teacher / Student):** Automated Safari WebDriver Admin walkthrough is blocked by `safaridriver`'s glass-pane session termination on manual sign-in (guided manual Admin checklist provided); Teacher and Student live browser walkthroughs require explicit approval of Action 3 (disposable staging accounts + UUID-scoped cleanup).
2. **Python 3.12 Local Verification:** Homebrew Python `3.12.16` is blocked on macOS 26.1 by the `libexpat` symbol mismatch (`_XML_SetAllocTrackerActivationThreshold`); resolve via source-built `pyenv` Python 3.12, macOS 26.2+, or Docker `python:3.12-slim`.
3. **Real-World Biometric Calibration:** Requires controlled evaluation with consented human subjects and real webcam hardware before enabling `ENABLE_AUTO_FACE_ATTENDANCE` in production.

---

## Final Verdict

**QA INCOMPLETE — EXPLAIN BLOCKERS**  
*(All code, automated unit/Pytest suites, production build, security header/bundle checks, `ENABLE_AUTO_FACE_ATTENDANCE="false"` safety gate, staging preflight, and 17/17 live Safari 26.1 public/auth/responsive/route-protection tests **PASSED**. Automated authenticated Safari walkthrough is blocked by Safari WebDriver's glass-pane lock on manual login (manual Admin checklist provided); Teacher/Student live walkthroughs await Action 3 approval; local Python 3.12 is blocked by macOS 26.1 `libexpat`; and consented real-camera biometric calibration remains required before production launch.)*
