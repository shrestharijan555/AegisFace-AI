import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "dotenv";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  academicSessions,
  attendanceCorrections,
  attendanceRecords,
  attendanceRequests,
  attendanceSessions,
  biometricConsents,
  classes,
  faceTemplates,
  notifications,
  sections,
  studentEnrollments,
  students,
  teacherAssignments,
  teachers,
  userProfiles,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { createAdminClient } from "@/lib/supabase/admin";

config({ path: ".env.local", quiet: true });

// ============================================================================
// EXPLICIT PROTECTED STAGING SAFEGUARDS (Loaded from gitignored local config)
// ============================================================================
const DEFAULT_PROTECTED_CONFIG_PATH = ".staging-protected-ids.json";

const uuidList = z.array(z.string().uuid()).default([]);

export const protectedConfigSchema = z
  .object({
    projectRef: z.string().regex(/^[a-z0-9]{12,32}$/, "Invalid Supabase project reference."),
    protectedAdminUserIds: z.array(z.string().uuid()).min(1),
    protectedAdminAuthIds: z.array(z.string().uuid()).min(1),
    protectedExistingSchoolUuids: z.array(z.string().uuid()).default([]),
  })
  .strict();

export type ProtectedConfig = z.infer<typeof protectedConfigSchema>;

const QA_SESSION_PREFIX = "QA-";
const QA_EMAIL_DOMAIN = "@aegisface-qa.invalid";

export const qaManifestSchema = z
  .object({
    qaRunId: z.string().min(4),
    createdAt: z.string(),
    projectRef: z.string().regex(/^[a-z0-9]{12,32}$/, "Invalid Supabase project reference."),
    authUserIds: uuidList,
    userIds: uuidList,
    teacherIds: uuidList,
    studentIds: uuidList,
    academicSessionIds: uuidList,
    classIds: uuidList,
    sectionIds: uuidList,
    teacherAssignmentIds: uuidList,
    studentEnrollmentIds: uuidList,
    attendanceSessionIds: uuidList,
    attendanceRecordIds: uuidList,
    attendanceRequestIds: uuidList,
    attendanceCorrectionIds: uuidList,
    biometricConsentIds: uuidList,
    faceTemplateIds: uuidList,
    notificationIds: uuidList,
  })
  .strict();

export type QaManifest = z.infer<typeof qaManifestSchema>;

const ENTITY_ARRAY_KEYS = [
  "authUserIds",
  "userIds",
  "teacherIds",
  "studentIds",
  "academicSessionIds",
  "classIds",
  "sectionIds",
  "teacherAssignmentIds",
  "studentEnrollmentIds",
  "attendanceSessionIds",
  "attendanceRecordIds",
  "attendanceRequestIds",
  "attendanceCorrectionIds",
  "biometricConsentIds",
  "faceTemplateIds",
  "notificationIds",
] as const;

export interface VerificationLookup {
  getUsers(ids: string[]): Promise<Array<{ id: string; role: string; email: string; supabaseAuthId: string | null }>>;
  getAuthUsers(ids: string[]): Promise<Array<{ id: string; email: string | null }>>;
  getAcademicSessions(ids: string[]): Promise<Array<{ id: string; name: string; isCurrent: boolean }>>;
  getClasses(ids: string[]): Promise<Array<{ id: string; academicSessionId: string }>>;
  getSections(ids: string[]): Promise<Array<{ id: string; classId: string }>>;
  getTeachers(ids: string[]): Promise<Array<{ id: string; userId: string }>>;
  getStudents(ids: string[]): Promise<Array<{ id: string; userId: string }>>;
  getTeacherAssignments(ids: string[]): Promise<Array<{ id: string; teacherId: string; sectionId: string }>>;
  getStudentEnrollments(ids: string[]): Promise<Array<{ id: string; studentId: string; academicSessionId: string; classId: string; sectionId: string }>>;
  getAttendanceSessions(ids: string[]): Promise<Array<{ id: string; academicSessionId: string; classId: string; sectionId: string }>>;
  getAttendanceRecords(ids: string[]): Promise<Array<{ id: string; subjectUserId: string; academicSessionId: string; classId: string | null; sectionId: string | null }>>;
  getAttendanceRequests(ids: string[]): Promise<Array<{ id: string; subjectUserId: string; academicSessionId: string }>>;
  getAttendanceCorrections(ids: string[]): Promise<Array<{ id: string; attendanceRecordId: string }>>;
  getBiometricConsents(ids: string[]): Promise<Array<{ id: string; userId: string }>>;
  getFaceTemplates(ids: string[]): Promise<Array<{ id: string; userId: string; consentId: string }>>;
  getNotifications(ids: string[]): Promise<Array<{ id: string; recipientUserId: string }>>;
}

export function loadProtectedConfig(configPath: string): ProtectedConfig {
  if (!fs.existsSync(configPath)) {
    throw new Error(
      `REFUSED: Protected IDs config file not found at '${configPath}'. Create this gitignored local file before running QA cleanup.`
    );
  }
  const raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as unknown;
  return protectedConfigSchema.parse(raw);
}

/**
 * Verifies the connected Supabase target URL matches the expected projectRef
 * before any cleanup operation can proceed.
 */
export function verifyTargetProject(
  expectedProjectRef: string,
  supabaseUrl: string | undefined = process.env.NEXT_PUBLIC_SUPABASE_URL
): void {
  if (!supabaseUrl) {
    throw new Error("REFUSED: NEXT_PUBLIC_SUPABASE_URL is not configured.");
  }
  let hostname = "";
  try {
    hostname = new URL(supabaseUrl).hostname.toLowerCase();
  } catch {
    throw new Error("REFUSED: NEXT_PUBLIC_SUPABASE_URL is not a valid URL.");
  }
  if (hostname !== `${expectedProjectRef.toLowerCase()}.supabase.co`) {
    throw new Error(
      "REFUSED: Connected Supabase project does not match the manifest/protected target projectRef."
    );
  }
}

/**
 * Pure structural, emptiness, duplicate/ambiguity, target-project, and protected-UUID validation.
 * Fails closed before any database connection or write occurs.
 */
export function validateManifestStructure(
  raw: unknown,
  protectedCfg: ProtectedConfig
): QaManifest {
  const manifest = qaManifestSchema.parse(raw);

  if (manifest.projectRef.toLowerCase() !== protectedCfg.projectRef.toLowerCase()) {
    throw new Error(
      "REFUSED: Manifest projectRef does not match protected staging configuration."
    );
  }

  // 1. Empty manifest protection
  const totalUuids = ENTITY_ARRAY_KEYS.reduce(
    (sum, key) => sum + manifest[key].length,
    0
  );
  if (totalUuids === 0) {
    throw new Error(
      "REFUSED: Manifest contains zero UUIDs across all entity categories."
    );
  }

  const protectedAdminSet = new Set([
    ...protectedCfg.protectedAdminUserIds.map((id) => id.toLowerCase()),
    ...protectedCfg.protectedAdminAuthIds.map((id) => id.toLowerCase()),
  ]);
  const protectedSchoolSet = new Set(
    protectedCfg.protectedExistingSchoolUuids.map((id) => id.toLowerCase())
  );

  // 2. Duplicate, ambiguous, and protected UUID checks across every category
  const seenGlobal = new Map<string, string>();
  for (const key of ENTITY_ARRAY_KEYS) {
    const seenInCategory = new Set<string>();
    for (const rawId of manifest[key]) {
      const id = rawId.toLowerCase();

      if (seenInCategory.has(id)) {
        throw new Error(`REFUSED: Duplicate UUID found in '${key}'.`);
      }
      seenInCategory.add(id);

      const priorCategory = seenGlobal.get(id);
      if (priorCategory) {
        throw new Error(
          `REFUSED: Ambiguous UUID appears in both '${priorCategory}' and '${key}'.`
        );
      }
      seenGlobal.set(id, key);

      if (protectedAdminSet.has(id)) {
        throw new Error(
          `REFUSED: Manifest references a protected Administrator identifier in '${key}'.`
        );
      }

      if (protectedSchoolSet.has(id)) {
        throw new Error(
          `REFUSED: Manifest references a protected pre-existing school record identifier in '${key}'.`
        );
      }
    }
  }

  // 3. Auth/User cardinality check (every QA user must pair with its Auth UUID)
  if (manifest.userIds.length !== manifest.authUserIds.length) {
    throw new Error(
      `REFUSED: userIds count (${manifest.userIds.length}) must match authUserIds count (${manifest.authUserIds.length}).`
    );
  }

  return manifest;
}

function assertAllFound(
  category: string,
  expectedIds: string[],
  foundRows: Array<{ id: string }>
) {
  const foundSet = new Set(foundRows.map((r) => r.id.toLowerCase()));
  const missingCount = expectedIds.filter((id) => !foundSet.has(id.toLowerCase())).length;
  if (missingCount > 0) {
    throw new Error(
      `REFUSED: ${missingCount} ${category} UUID(s) do not exist in the target database.`
    );
  }
  if (foundRows.length !== expectedIds.length) {
    throw new Error(
      `REFUSED: Ambiguous ${category} lookup — expected ${expectedIds.length} row(s), got ${foundRows.length}.`
    );
  }
}

/**
 * Read-only database existence, relationship integrity, and QA-dataset ownership verification.
 * Fails closed on any missing UUID, broken relationship, Admin role, or non-QA record.
 */
export async function verifyManifestEntities(
  manifest: QaManifest,
  lookup: VerificationLookup
): Promise<void> {
  const userIdSet = new Set(manifest.userIds.map((id) => id.toLowerCase()));
  const authIdSet = new Set(manifest.authUserIds.map((id) => id.toLowerCase()));
  const sessionIdSet = new Set(manifest.academicSessionIds.map((id) => id.toLowerCase()));
  const classIdSet = new Set(manifest.classIds.map((id) => id.toLowerCase()));
  const sectionIdSet = new Set(manifest.sectionIds.map((id) => id.toLowerCase()));
  const teacherIdSet = new Set(manifest.teacherIds.map((id) => id.toLowerCase()));
  const studentIdSet = new Set(manifest.studentIds.map((id) => id.toLowerCase()));
  const recordIdSet = new Set(manifest.attendanceRecordIds.map((id) => id.toLowerCase()));
  const consentIdSet = new Set(manifest.biometricConsentIds.map((id) => id.toLowerCase()));

  if (manifest.userIds.length > 0) {
    const dbUsers = await lookup.getUsers(manifest.userIds);
    assertAllFound("userIds", manifest.userIds, dbUsers);

    const dbAuthUsers = await lookup.getAuthUsers(manifest.authUserIds);
    assertAllFound("authUserIds", manifest.authUserIds, dbAuthUsers);

    const expectedAuthIdsFromUsers = new Set<string>();
    for (const u of dbUsers) {
      if (u.role === USER_ROLES.ADMIN) {
        throw new Error(
          "REFUSED: Target user has role='admin'. Cleanup will never delete Administrator accounts."
        );
      }
      if (!u.email.toLowerCase().endsWith(QA_EMAIL_DOMAIN)) {
        throw new Error(
          `REFUSED: Target user does not belong to QA dataset domain ('${QA_EMAIL_DOMAIN}').`
        );
      }
      if (!u.supabaseAuthId || !authIdSet.has(u.supabaseAuthId.toLowerCase())) {
        throw new Error(
          "REFUSED: Target user supabaseAuthId does not match manifest.authUserIds."
        );
      }
      expectedAuthIdsFromUsers.add(u.supabaseAuthId.toLowerCase());
    }

    for (const au of dbAuthUsers) {
      if (!expectedAuthIdsFromUsers.has(au.id.toLowerCase())) {
        throw new Error(
          "REFUSED: Target Auth user is not linked to any user in manifest.userIds."
        );
      }
      if (!au.email || !au.email.toLowerCase().endsWith(QA_EMAIL_DOMAIN)) {
        throw new Error(
          `REFUSED: Target Auth user does not belong to QA dataset domain ('${QA_EMAIL_DOMAIN}').`
        );
      }
    }
  }

  if (manifest.academicSessionIds.length > 0) {
    const rows = await lookup.getAcademicSessions(manifest.academicSessionIds);
    assertAllFound("academicSessionIds", manifest.academicSessionIds, rows);
    for (const row of rows) {
      if (row.isCurrent) {
        throw new Error(
          "REFUSED: Target academic session has is_current=true and cannot be deleted by QA cleanup."
        );
      }
      if (!row.name.startsWith(QA_SESSION_PREFIX)) {
        throw new Error(
          `REFUSED: Target academic session does not belong to QA dataset ('${QA_SESSION_PREFIX}*').`
        );
      }
    }
  }

  if (manifest.classIds.length > 0) {
    const rows = await lookup.getClasses(manifest.classIds);
    assertAllFound("classIds", manifest.classIds, rows);
    for (const row of rows) {
      if (!sessionIdSet.has(row.academicSessionId.toLowerCase())) {
        throw new Error("REFUSED: Target class belongs to a session outside QA manifest.");
      }
    }
  }

  if (manifest.sectionIds.length > 0) {
    const rows = await lookup.getSections(manifest.sectionIds);
    assertAllFound("sectionIds", manifest.sectionIds, rows);
    for (const row of rows) {
      if (!classIdSet.has(row.classId.toLowerCase())) {
        throw new Error("REFUSED: Target section belongs to a class outside QA manifest.");
      }
    }
  }

  if (manifest.teacherIds.length > 0) {
    const rows = await lookup.getTeachers(manifest.teacherIds);
    assertAllFound("teacherIds", manifest.teacherIds, rows);
    for (const row of rows) {
      if (!userIdSet.has(row.userId.toLowerCase())) {
        throw new Error("REFUSED: Target teacher belongs to a user outside QA manifest.");
      }
    }
  }

  if (manifest.studentIds.length > 0) {
    const rows = await lookup.getStudents(manifest.studentIds);
    assertAllFound("studentIds", manifest.studentIds, rows);
    for (const row of rows) {
      if (!userIdSet.has(row.userId.toLowerCase())) {
        throw new Error("REFUSED: Target student belongs to a user outside QA manifest.");
      }
    }
  }

  if (manifest.teacherAssignmentIds.length > 0) {
    const rows = await lookup.getTeacherAssignments(manifest.teacherAssignmentIds);
    assertAllFound("teacherAssignmentIds", manifest.teacherAssignmentIds, rows);
    for (const row of rows) {
      if (!teacherIdSet.has(row.teacherId.toLowerCase()) || !sectionIdSet.has(row.sectionId.toLowerCase())) {
        throw new Error("REFUSED: Teacher assignment references teacher/section outside QA manifest.");
      }
    }
  }

  if (manifest.studentEnrollmentIds.length > 0) {
    const rows = await lookup.getStudentEnrollments(manifest.studentEnrollmentIds);
    assertAllFound("studentEnrollmentIds", manifest.studentEnrollmentIds, rows);
    for (const row of rows) {
      if (
        !studentIdSet.has(row.studentId.toLowerCase()) ||
        !sessionIdSet.has(row.academicSessionId.toLowerCase()) ||
        !classIdSet.has(row.classId.toLowerCase()) ||
        !sectionIdSet.has(row.sectionId.toLowerCase())
      ) {
        throw new Error("REFUSED: Student enrollment references entity outside QA manifest.");
      }
    }
  }

  if (manifest.attendanceSessionIds.length > 0) {
    const rows = await lookup.getAttendanceSessions(manifest.attendanceSessionIds);
    assertAllFound("attendanceSessionIds", manifest.attendanceSessionIds, rows);
    for (const row of rows) {
      if (
        !sessionIdSet.has(row.academicSessionId.toLowerCase()) ||
        !classIdSet.has(row.classId.toLowerCase()) ||
        !sectionIdSet.has(row.sectionId.toLowerCase())
      ) {
        throw new Error("REFUSED: Attendance session references entity outside QA manifest.");
      }
    }
  }

  if (manifest.attendanceRecordIds.length > 0) {
    const rows = await lookup.getAttendanceRecords(manifest.attendanceRecordIds);
    assertAllFound("attendanceRecordIds", manifest.attendanceRecordIds, rows);
    for (const row of rows) {
      if (
        !userIdSet.has(row.subjectUserId.toLowerCase()) ||
        !sessionIdSet.has(row.academicSessionId.toLowerCase()) ||
        (row.classId !== null && !classIdSet.has(row.classId.toLowerCase())) ||
        (row.sectionId !== null && !sectionIdSet.has(row.sectionId.toLowerCase()))
      ) {
        throw new Error("REFUSED: Attendance record references entity outside QA manifest.");
      }
    }
  }

  if (manifest.attendanceRequestIds.length > 0) {
    const rows = await lookup.getAttendanceRequests(manifest.attendanceRequestIds);
    assertAllFound("attendanceRequestIds", manifest.attendanceRequestIds, rows);
    for (const row of rows) {
      if (
        !userIdSet.has(row.subjectUserId.toLowerCase()) ||
        !sessionIdSet.has(row.academicSessionId.toLowerCase())
      ) {
        throw new Error("REFUSED: Attendance request references entity outside QA manifest.");
      }
    }
  }

  if (manifest.attendanceCorrectionIds.length > 0) {
    const rows = await lookup.getAttendanceCorrections(manifest.attendanceCorrectionIds);
    assertAllFound("attendanceCorrectionIds", manifest.attendanceCorrectionIds, rows);
    for (const row of rows) {
      if (!recordIdSet.has(row.attendanceRecordId.toLowerCase())) {
        throw new Error("REFUSED: Attendance correction references record outside QA manifest.");
      }
    }
  }

  if (manifest.biometricConsentIds.length > 0) {
    const rows = await lookup.getBiometricConsents(manifest.biometricConsentIds);
    assertAllFound("biometricConsentIds", manifest.biometricConsentIds, rows);
    for (const row of rows) {
      if (!userIdSet.has(row.userId.toLowerCase())) {
        throw new Error("REFUSED: Biometric consent references user outside QA manifest.");
      }
    }
  }

  if (manifest.faceTemplateIds.length > 0) {
    const rows = await lookup.getFaceTemplates(manifest.faceTemplateIds);
    assertAllFound("faceTemplateIds", manifest.faceTemplateIds, rows);
    for (const row of rows) {
      if (
        !userIdSet.has(row.userId.toLowerCase()) ||
        !consentIdSet.has(row.consentId.toLowerCase())
      ) {
        throw new Error("REFUSED: Face template references user/consent outside QA manifest.");
      }
    }
  }

  if (manifest.notificationIds.length > 0) {
    const rows = await lookup.getNotifications(manifest.notificationIds);
    assertAllFound("notificationIds", manifest.notificationIds, rows);
    for (const row of rows) {
      if (!userIdSet.has(row.recipientUserId.toLowerCase())) {
        throw new Error("REFUSED: Notification references recipient outside QA manifest.");
      }
    }
  }
}

function createLiveVerificationLookup(): VerificationLookup {
  return {
    getUsers: (ids) =>
      db
        .select({
          id: users.id,
          role: users.role,
          email: users.email,
          supabaseAuthId: users.supabaseAuthId,
        })
        .from(users)
        .where(inArray(users.id, ids)),
    getAuthUsers: async (ids) => {
      const adminSupabase = createAdminClient();
      if (!adminSupabase) {
        throw new Error("REFUSED: Supabase Admin client unavailable for Auth verification.");
      }
      const found: Array<{ id: string; email: string | null }> = [];
      for (const id of ids) {
        const { data, error } = await adminSupabase.auth.admin.getUserById(id);
        if (!error && data.user) {
          found.push({ id: data.user.id, email: data.user.email ?? null });
        }
      }
      return found;
    },
    getAcademicSessions: (ids) =>
      db
        .select({
          id: academicSessions.id,
          name: academicSessions.name,
          isCurrent: academicSessions.isCurrent,
        })
        .from(academicSessions)
        .where(inArray(academicSessions.id, ids)),
    getClasses: (ids) =>
      db
        .select({ id: classes.id, academicSessionId: classes.academicSessionId })
        .from(classes)
        .where(inArray(classes.id, ids)),
    getSections: (ids) =>
      db
        .select({ id: sections.id, classId: sections.classId })
        .from(sections)
        .where(inArray(sections.id, ids)),
    getTeachers: (ids) =>
      db
        .select({ id: teachers.id, userId: teachers.userId })
        .from(teachers)
        .where(inArray(teachers.id, ids)),
    getStudents: (ids) =>
      db
        .select({ id: students.id, userId: students.userId })
        .from(students)
        .where(inArray(students.id, ids)),
    getTeacherAssignments: (ids) =>
      db
        .select({
          id: teacherAssignments.id,
          teacherId: teacherAssignments.teacherId,
          sectionId: teacherAssignments.sectionId,
        })
        .from(teacherAssignments)
        .where(inArray(teacherAssignments.id, ids)),
    getStudentEnrollments: (ids) =>
      db
        .select({
          id: studentEnrollments.id,
          studentId: studentEnrollments.studentId,
          academicSessionId: studentEnrollments.academicSessionId,
          classId: studentEnrollments.classId,
          sectionId: studentEnrollments.sectionId,
        })
        .from(studentEnrollments)
        .where(inArray(studentEnrollments.id, ids)),
    getAttendanceSessions: (ids) =>
      db
        .select({
          id: attendanceSessions.id,
          academicSessionId: attendanceSessions.academicSessionId,
          classId: attendanceSessions.classId,
          sectionId: attendanceSessions.sectionId,
        })
        .from(attendanceSessions)
        .where(inArray(attendanceSessions.id, ids)),
    getAttendanceRecords: (ids) =>
      db
        .select({
          id: attendanceRecords.id,
          subjectUserId: attendanceRecords.subjectUserId,
          academicSessionId: attendanceRecords.academicSessionId,
          classId: attendanceRecords.classId,
          sectionId: attendanceRecords.sectionId,
        })
        .from(attendanceRecords)
        .where(inArray(attendanceRecords.id, ids)),
    getAttendanceRequests: (ids) =>
      db
        .select({
          id: attendanceRequests.id,
          subjectUserId: attendanceRequests.subjectUserId,
          academicSessionId: attendanceRequests.academicSessionId,
        })
        .from(attendanceRequests)
        .where(inArray(attendanceRequests.id, ids)),
    getAttendanceCorrections: (ids) =>
      db
        .select({
          id: attendanceCorrections.id,
          attendanceRecordId: attendanceCorrections.attendanceRecordId,
        })
        .from(attendanceCorrections)
        .where(inArray(attendanceCorrections.id, ids)),
    getBiometricConsents: (ids) =>
      db
        .select({ id: biometricConsents.id, userId: biometricConsents.userId })
        .from(biometricConsents)
        .where(inArray(biometricConsents.id, ids)),
    getFaceTemplates: (ids) =>
      db
        .select({
          id: faceTemplates.id,
          userId: faceTemplates.userId,
          consentId: faceTemplates.consentId,
        })
        .from(faceTemplates)
        .where(inArray(faceTemplates.id, ids)),
    getNotifications: (ids) =>
      db
        .select({ id: notifications.id, recipientUserId: notifications.recipientUserId })
        .from(notifications)
        .where(inArray(notifications.id, ids)),
  };
}

export function buildDryRunSummary(manifest: QaManifest) {
  return {
    attendanceCorrections: manifest.attendanceCorrectionIds.length,
    attendanceRequests: manifest.attendanceRequestIds.length,
    attendanceRecords: manifest.attendanceRecordIds.length,
    attendanceSessions: manifest.attendanceSessionIds.length,
    faceTemplates: manifest.faceTemplateIds.length,
    biometricConsents: manifest.biometricConsentIds.length,
    notifications: manifest.notificationIds.length,
    studentEnrollments: manifest.studentEnrollmentIds.length,
    teacherAssignments: manifest.teacherAssignmentIds.length,
    students: manifest.studentIds.length,
    teachers: manifest.teacherIds.length,
    sections: manifest.sectionIds.length,
    classes: manifest.classIds.length,
    academicSessions: manifest.academicSessionIds.length,
    users: manifest.userIds.length,
    authUsers: manifest.authUserIds.length,
  };
}

function parseArgs() {
  const args = process.argv.slice(2);
  const manifestIdx = args.indexOf("--manifest");
  const manifestPath = manifestIdx !== -1 ? args[manifestIdx + 1] : undefined;
  const protectedIdx = args.indexOf("--protected");
  const protectedPath =
    protectedIdx !== -1 && args[protectedIdx + 1]
      ? args[protectedIdx + 1]!
      : DEFAULT_PROTECTED_CONFIG_PATH;
  const confirmDelete = args.includes("--confirm-delete");
  return { manifestPath, protectedPath, confirmDelete };
}

async function main() {
  const { manifestPath, protectedPath, confirmDelete } = parseArgs();
  if (!manifestPath) {
    throw new Error(
      "Usage: npx tsx scripts/cleanup-staging-qa.ts --manifest <path-to-qa-manifest.json> [--protected .staging-protected-ids.json] [--confirm-delete]"
    );
  }

  const protectedCfg = loadProtectedConfig(protectedPath);
  const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as unknown;
  const manifest = validateManifestStructure(raw, protectedCfg);

  // Verify connected Supabase target matches expected projectRef before any DB access
  verifyTargetProject(protectedCfg.projectRef);

  // Read-only existence, relationship, and QA-ownership verification BEFORE any action
  await verifyManifestEntities(manifest, createLiveVerificationLookup());

  console.log(`QA Cleanup Manifest Verified: runId=${manifest.qaRunId}`);
  console.log(`Mode: ${confirmDelete ? "EXECUTE DELETE" : "DRY RUN (no changes)"}`);

  if (!confirmDelete) {
    console.log("Dry-run summary (pass --confirm-delete to execute):");
    console.log(buildDryRunSummary(manifest));
    return;
  }

  // Strict reverse foreign-key deletion order inside one atomic DB transaction
  await db.transaction(async (tx) => {
    if (manifest.attendanceCorrectionIds.length > 0) {
      await tx
        .delete(attendanceCorrections)
        .where(inArray(attendanceCorrections.id, manifest.attendanceCorrectionIds));
    }
    if (manifest.attendanceRequestIds.length > 0) {
      await tx
        .delete(attendanceRequests)
        .where(inArray(attendanceRequests.id, manifest.attendanceRequestIds));
    }
    if (manifest.attendanceRecordIds.length > 0) {
      await tx
        .delete(attendanceRecords)
        .where(inArray(attendanceRecords.id, manifest.attendanceRecordIds));
    }
    if (manifest.attendanceSessionIds.length > 0) {
      await tx
        .delete(attendanceSessions)
        .where(inArray(attendanceSessions.id, manifest.attendanceSessionIds));
    }
    if (manifest.faceTemplateIds.length > 0) {
      await tx
        .delete(faceTemplates)
        .where(inArray(faceTemplates.id, manifest.faceTemplateIds));
    }
    if (manifest.biometricConsentIds.length > 0) {
      await tx
        .delete(biometricConsents)
        .where(inArray(biometricConsents.id, manifest.biometricConsentIds));
    }
    if (manifest.notificationIds.length > 0) {
      await tx
        .delete(notifications)
        .where(inArray(notifications.id, manifest.notificationIds));
    }
    if (manifest.studentEnrollmentIds.length > 0) {
      await tx
        .delete(studentEnrollments)
        .where(inArray(studentEnrollments.id, manifest.studentEnrollmentIds));
    }
    if (manifest.teacherAssignmentIds.length > 0) {
      await tx
        .delete(teacherAssignments)
        .where(inArray(teacherAssignments.id, manifest.teacherAssignmentIds));
    }
    if (manifest.studentIds.length > 0) {
      await tx.delete(students).where(inArray(students.id, manifest.studentIds));
    }
    if (manifest.teacherIds.length > 0) {
      await tx.delete(teachers).where(inArray(teachers.id, manifest.teacherIds));
    }
    if (manifest.sectionIds.length > 0) {
      await tx.delete(sections).where(inArray(sections.id, manifest.sectionIds));
    }
    if (manifest.classIds.length > 0) {
      await tx.delete(classes).where(inArray(classes.id, manifest.classIds));
    }
    if (manifest.academicSessionIds.length > 0) {
      await tx
        .delete(academicSessions)
        .where(inArray(academicSessions.id, manifest.academicSessionIds));
    }
    if (manifest.userIds.length > 0) {
      await tx
        .delete(userProfiles)
        .where(inArray(userProfiles.userId, manifest.userIds));
      await tx.delete(users).where(inArray(users.id, manifest.userIds));
    }
  });

  // Delete disposable Supabase Auth users by explicit UUID only
  const adminSupabase = createAdminClient();
  if (!adminSupabase) {
    throw new Error("Supabase Admin client unavailable for Auth cleanup.");
  }
  for (const authId of manifest.authUserIds) {
    const { error } = await adminSupabase.auth.admin.deleteUser(authId);
    if (error) {
      throw new Error(`Failed to delete disposable Auth user: ${error.message}`);
    }
  }

  console.log("QA cleanup completed cleanly.");
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main()
    .then(() => process.exit(0))
    .catch((err: unknown) => {
      console.error("[CLEANUP ERROR]", err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
