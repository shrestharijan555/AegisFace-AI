import { relations } from "drizzle-orm";
import {
  academicSessions,
  classes,
  sections,
  studentEnrollments,
  teacherAssignments,
} from "./academics";
import {
  attendanceCorrections,
  attendanceRecords,
  attendanceRequests,
  attendanceSchedules,
  attendanceSessions,
} from "./attendance";
import { biometricConsents, faceTemplates } from "./biometrics";
import { auditLogs, holidays, notifications, systemSettings } from "./support";
import { students, teachers, userProfiles, users } from "./users";

export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(userProfiles, {
    fields: [users.id],
    references: [userProfiles.userId],
  }),
  teacher: one(teachers, {
    fields: [users.id],
    references: [teachers.userId],
  }),
  student: one(students, {
    fields: [users.id],
    references: [students.userId],
  }),
  faceTemplate: one(faceTemplates, {
    fields: [users.id],
    references: [faceTemplates.userId],
  }),
  biometricConsents: many(biometricConsents),
  notifications: many(notifications),
  auditLogs: many(auditLogs),
}));

export const userProfilesRelations = relations(userProfiles, ({ one }) => ({
  user: one(users, {
    fields: [userProfiles.userId],
    references: [users.id],
  }),
}));

export const teachersRelations = relations(teachers, ({ one, many }) => ({
  user: one(users, {
    fields: [teachers.userId],
    references: [users.id],
  }),
  assignments: many(teacherAssignments),
  classTeacherSections: many(sections),
}));

export const studentsRelations = relations(students, ({ one, many }) => ({
  user: one(users, {
    fields: [students.userId],
    references: [users.id],
  }),
  enrollments: many(studentEnrollments),
}));

export const academicSessionsRelations = relations(academicSessions, ({ many }) => ({
  classes: many(classes),
  enrollments: many(studentEnrollments),
  schedules: many(attendanceSchedules),
  attendanceSessions: many(attendanceSessions),
  attendanceRecords: many(attendanceRecords),
  holidays: many(holidays),
}));

export const classesRelations = relations(classes, ({ one, many }) => ({
  academicSession: one(academicSessions, {
    fields: [classes.academicSessionId],
    references: [academicSessions.id],
  }),
  sections: many(sections),
  enrollments: many(studentEnrollments),
  schedules: many(attendanceSchedules),
}));

export const sectionsRelations = relations(sections, ({ one, many }) => ({
  schoolClass: one(classes, {
    fields: [sections.classId],
    references: [classes.id],
  }),
  classTeacher: one(teachers, {
    fields: [sections.classTeacherId],
    references: [teachers.id],
  }),
  teacherAssignments: many(teacherAssignments),
  enrollments: many(studentEnrollments),
}));

export const teacherAssignmentsRelations = relations(teacherAssignments, ({ one }) => ({
  teacher: one(teachers, {
    fields: [teacherAssignments.teacherId],
    references: [teachers.id],
  }),
  section: one(sections, {
    fields: [teacherAssignments.sectionId],
    references: [sections.id],
  }),
}));

export const studentEnrollmentsRelations = relations(studentEnrollments, ({ one }) => ({
  student: one(students, {
    fields: [studentEnrollments.studentId],
    references: [students.id],
  }),
  academicSession: one(academicSessions, {
    fields: [studentEnrollments.academicSessionId],
    references: [academicSessions.id],
  }),
  schoolClass: one(classes, {
    fields: [studentEnrollments.classId],
    references: [classes.id],
  }),
  section: one(sections, {
    fields: [studentEnrollments.sectionId],
    references: [sections.id],
  }),
}));

export const attendanceRecordsRelations = relations(
  attendanceRecords,
  ({ one, many }) => ({
    subjectUser: one(users, {
      fields: [attendanceRecords.subjectUserId],
      references: [users.id],
    }),
    academicSession: one(academicSessions, {
      fields: [attendanceRecords.academicSessionId],
      references: [academicSessions.id],
    }),
    schoolClass: one(classes, {
      fields: [attendanceRecords.classId],
      references: [classes.id],
    }),
    section: one(sections, {
      fields: [attendanceRecords.sectionId],
      references: [sections.id],
    }),
    attendanceSession: one(attendanceSessions, {
      fields: [attendanceRecords.attendanceSessionId],
      references: [attendanceSessions.id],
    }),
    corrections: many(attendanceCorrections),
  })
);

export const attendanceRequestsRelations = relations(attendanceRequests, ({ one }) => ({
  subjectUser: one(users, {
    fields: [attendanceRequests.subjectUserId],
    references: [users.id],
  }),
  reviewer: one(users, {
    fields: [attendanceRequests.reviewerUserId],
    references: [users.id],
  }),
  attendanceRecord: one(attendanceRecords, {
    fields: [attendanceRequests.attendanceRecordId],
    references: [attendanceRecords.id],
  }),
}));

export const attendanceCorrectionsRelations = relations(
  attendanceCorrections,
  ({ one }) => ({
    attendanceRecord: one(attendanceRecords, {
      fields: [attendanceCorrections.attendanceRecordId],
      references: [attendanceRecords.id],
    }),
    attendanceRequest: one(attendanceRequests, {
      fields: [attendanceCorrections.attendanceRequestId],
      references: [attendanceRequests.id],
    }),
  })
);

export const biometricConsentsRelations = relations(biometricConsents, ({ one }) => ({
  user: one(users, {
    fields: [biometricConsents.userId],
    references: [users.id],
  }),
}));

export const faceTemplatesRelations = relations(faceTemplates, ({ one }) => ({
  user: one(users, {
    fields: [faceTemplates.userId],
    references: [users.id],
  }),
  consent: one(biometricConsents, {
    fields: [faceTemplates.consentId],
    references: [biometricConsents.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  recipient: one(users, {
    fields: [notifications.recipientUserId],
    references: [users.id],
  }),
}));

export const holidaysRelations = relations(holidays, ({ one }) => ({
  academicSession: one(academicSessions, {
    fields: [holidays.academicSessionId],
    references: [academicSessions.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
  }),
}));

export const systemSettingsRelations = relations(systemSettings, ({ one }) => ({
  updatedBy: one(users, {
    fields: [systemSettings.updatedByUserId],
    references: [users.id],
  }),
}));
