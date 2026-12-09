import { z } from "zod";
import { HHMM_REGEX } from "./engine";

export const createScheduleSchema = z
  .object({
    academicSessionId: z.string().uuid("Select a valid academic session."),
    classId: z.string().uuid().optional().or(z.literal("")),
    name: z.string().trim().min(2, "Schedule name is required.").max(120),
    startTime: z.string().regex(HHMM_REGEX, "Start time must be HH:MM (24h)."),
    lateCutoffTime: z.string().regex(HHMM_REGEX, "Late cutoff must be HH:MM (24h)."),
    endTime: z.string().regex(HHMM_REGEX, "End time must be HH:MM (24h)."),
    isDefault: z.boolean().default(false),
  })
  .refine((d) => d.lateCutoffTime >= d.startTime && d.endTime > d.startTime, {
    message: "Late cutoff must be >= start time and end time must be > start time.",
    path: ["lateCutoffTime"],
  });

export const openSessionSchema = z.object({
  academicSessionId: z.string().uuid("Select an academic session."),
  classId: z.string().uuid("Select a class."),
  sectionId: z.string().uuid("Select a section."),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
  lateCutoffTime: z
    .string()
    .regex(HHMM_REGEX, "Late cutoff must be HH:MM (24h).")
    .optional()
    .or(z.literal("")),
});

export const closeSessionSchema = z.object({
  attendanceSessionId: z.string().uuid("Invalid attendance session ID."),
});

export const manualAttendanceSchema = z.object({
  attendanceSessionId: z.string().uuid("Invalid attendance session ID."),
  studentUserId: z.string().uuid("Invalid student user ID."),
  status: z.enum(["present", "late", "absent", "excused"]),
  remarks: z.string().trim().max(500).optional().or(z.literal("")),
  correctionReason: z.string().trim().max(500).optional().or(z.literal("")),
});

export const checkOutSchema = z.object({
  attendanceRecordId: z.string().uuid("Invalid attendance record ID."),
});

export const updateCutoffSettingSchema = z.object({
  defaultLateCutoff: z
    .string()
    .regex(HHMM_REGEX, "Cutoff time must be in 24-hour HH:MM format (e.g. 09:15)."),
});
