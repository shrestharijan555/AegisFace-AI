import { pgEnum } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["admin", "teacher", "student"]);

export const accountStatusEnum = pgEnum("account_status", [
  "pending_approval",
  "active",
  "suspended",
  "inactive",
]);

export const genderEnum = pgEnum("gender", [
  "male",
  "female",
  "other",
  "prefer_not_to_say",
]);

export const enrollmentStatusEnum = pgEnum("enrollment_status", [
  "active",
  "promoted",
  "transferred",
  "graduated",
  "withdrawn",
]);

export const attendanceStatusEnum = pgEnum("attendance_status", [
  "present",
  "late",
  "absent",
  "excused",
]);

export const attendanceSessionStatusEnum = pgEnum("attendance_session_status", [
  "open",
  "closed",
]);

export const verificationMethodEnum = pgEnum("verification_method", [
  "face_auto",
  "face_manual_verified",
  "manual_entry",
  "manual_corrected",
  "request_approved",
  "session_close_auto",
]);

export const attendanceRequestStatusEnum = pgEnum("attendance_request_status", [
  "pending",
  "approved",
  "rejected",
]);

export const biometricConsentStatusEnum = pgEnum("biometric_consent_status", [
  "granted",
  "withdrawn",
  "declined",
]);

export const notificationTypeEnum = pgEnum("notification_type", [
  "attendance_marked",
  "request_submitted",
  "request_approved",
  "request_rejected",
  "attendance_corrected",
  "account_created",
  "account_approved",
  "teacher_assigned",
  "announcement",
]);

export const subjectTypeEnum = pgEnum("subject_type", ["student", "teacher"]);
