import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import {
  attendanceRequestStatusEnum,
  attendanceSessionStatusEnum,
  attendanceStatusEnum,
  subjectTypeEnum,
  verificationMethodEnum,
} from "./enums";
import { academicSessions, classes, sections } from "./academics";
import { users } from "./users";

export const attendanceSchedules = pgTable(
  "attendance_schedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    academicSessionId: uuid("academic_session_id")
      .notNull()
      .references(() => academicSessions.id, { onDelete: "restrict" }),
    classId: uuid("class_id").references(() => classes.id, { onDelete: "restrict" }),
    name: varchar("name", { length: 120 }).notNull(),
    startTime: varchar("start_time", { length: 5 }).default("09:00").notNull(),
    lateCutoffTime: varchar("late_cutoff_time", { length: 5 }).default("09:15").notNull(),
    endTime: varchar("end_time", { length: 5 }).default("16:00").notNull(),
    workingDays: jsonb("working_days")
      .$type<number[]>()
      .default([0, 1, 2, 3, 4, 5])
      .notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ix_attendance_schedules_session_class").on(
      table.academicSessionId,
      table.classId,
      table.isActive
    ),
  ]
);

export const attendanceSessions = pgTable(
  "attendance_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    academicSessionId: uuid("academic_session_id")
      .notNull()
      .references(() => academicSessions.id, { onDelete: "restrict" }),
    classId: uuid("class_id")
      .notNull()
      .references(() => classes.id, { onDelete: "restrict" }),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "restrict" }),
    scheduleId: uuid("schedule_id").references(() => attendanceSchedules.id, {
      onDelete: "set null",
    }),
    sessionDate: date("session_date").notNull(),
    status: attendanceSessionStatusEnum("status").default("open").notNull(),
    lateCutoffTime: varchar("late_cutoff_time", { length: 5 }).default("09:15").notNull(),
    openedByUserId: uuid("opened_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    openedAt: timestamp("opened_at", { withTimezone: true }).defaultNow().notNull(),
    closedByUserId: uuid("closed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("uq_attendance_sessions_daily").on(
      table.sessionDate,
      table.classId,
      table.sectionId
    ),
    index("ix_attendance_sessions_date_status").on(table.sessionDate, table.status),
  ]
);

export const attendanceRecords = pgTable(
  "attendance_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    attendanceCode: varchar("attendance_code", { length: 64 }).unique().notNull(),
    subjectUserId: uuid("subject_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    subjectType: subjectTypeEnum("subject_type").notNull(),
    academicSessionId: uuid("academic_session_id")
      .notNull()
      .references(() => academicSessions.id, { onDelete: "restrict" }),
    classId: uuid("class_id").references(() => classes.id, { onDelete: "restrict" }),
    sectionId: uuid("section_id").references(() => sections.id, { onDelete: "restrict" }),
    attendanceSessionId: uuid("attendance_session_id").references(
      () => attendanceSessions.id,
      { onDelete: "restrict" }
    ),
    attendanceDate: date("attendance_date").notNull(),
    status: attendanceStatusEnum("status").notNull(),
    verificationMethod: verificationMethodEnum("verification_method").notNull(),
    checkInTime: timestamp("check_in_time", { withTimezone: true }),
    checkOutTime: timestamp("check_out_time", { withTimezone: true }),
    durationMinutes: integer("duration_minutes"),
    confidenceScore: real("confidence_score"),
    markedByUserId: uuid("marked_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    checkOutByUserId: uuid("check_out_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    remarks: text("remarks"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("uq_attendance_records_subject_daily").on(
      table.subjectUserId,
      table.attendanceDate,
      table.academicSessionId
    ),
    check(
      "chk_attendance_checkout_after_checkin",
      sql`${table.checkOutTime} IS NULL OR ${table.checkInTime} IS NULL OR ${table.checkOutTime} >= ${table.checkInTime}`
    ),
    index("ix_attendance_records_date_section").on(
      table.attendanceDate,
      table.classId,
      table.sectionId
    ),
    index("ix_attendance_records_subject_date").on(
      table.subjectUserId,
      table.attendanceDate
    ),
  ]
);

export const attendanceRequests = pgTable(
  "attendance_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    subjectUserId: uuid("subject_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    subjectType: subjectTypeEnum("subject_type").notNull(),
    academicSessionId: uuid("academic_session_id")
      .notNull()
      .references(() => academicSessions.id, { onDelete: "restrict" }),
    classId: uuid("class_id").references(() => classes.id, { onDelete: "restrict" }),
    sectionId: uuid("section_id").references(() => sections.id, { onDelete: "restrict" }),
    attendanceRecordId: uuid("attendance_record_id").references(
      () => attendanceRecords.id,
      { onDelete: "set null" }
    ),
    attendanceDate: date("attendance_date").notNull(),
    requestedStatus: attendanceStatusEnum("requested_status").notNull(),
    reason: text("reason").notNull(),
    evidenceStoragePath: text("evidence_storage_path"),
    status: attendanceRequestStatusEnum("status").default("pending").notNull(),
    reviewerUserId: uuid("reviewer_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewerComments: text("reviewer_comments"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      "chk_attendance_request_no_self_review",
      sql`${table.reviewerUserId} IS NULL OR ${table.reviewerUserId} <> ${table.subjectUserId}`
    ),
    index("ix_attendance_requests_status_section").on(
      table.status,
      table.sectionId,
      table.attendanceDate
    ),
    index("ix_attendance_requests_subject").on(table.subjectUserId, table.createdAt),
  ]
);

export const attendanceCorrections = pgTable(
  "attendance_corrections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    attendanceRecordId: uuid("attendance_record_id")
      .notNull()
      .references(() => attendanceRecords.id, { onDelete: "restrict" }),
    attendanceRequestId: uuid("attendance_request_id").references(
      () => attendanceRequests.id,
      { onDelete: "set null" }
    ),
    previousStatus: attendanceStatusEnum("previous_status"),
    newStatus: attendanceStatusEnum("new_status").notNull(),
    previousCheckInTime: timestamp("previous_check_in_time", { withTimezone: true }),
    newCheckInTime: timestamp("new_check_in_time", { withTimezone: true }),
    previousCheckOutTime: timestamp("previous_check_out_time", { withTimezone: true }),
    newCheckOutTime: timestamp("new_check_out_time", { withTimezone: true }),
    reason: text("reason").notNull(),
    correctedByUserId: uuid("corrected_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ix_attendance_corrections_record").on(
      table.attendanceRecordId,
      table.createdAt
    ),
  ]
);
