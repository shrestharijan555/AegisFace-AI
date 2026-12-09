import { z } from "zod";

export const STANDARD_CLASSES = [
  { name: "Nursery", numericLevel: -2 },
  { name: "LKG", numericLevel: -1 },
  { name: "UKG", numericLevel: 0 },
  { name: "Grade 1", numericLevel: 1 },
  { name: "Grade 2", numericLevel: 2 },
  { name: "Grade 3", numericLevel: 3 },
  { name: "Grade 4", numericLevel: 4 },
  { name: "Grade 5", numericLevel: 5 },
  { name: "Grade 6", numericLevel: 6 },
  { name: "Grade 7", numericLevel: 7 },
  { name: "Grade 8", numericLevel: 8 },
  { name: "Grade 9", numericLevel: 9 },
  { name: "Grade 10", numericLevel: 10 },
  { name: "Grade 11", numericLevel: 11 },
  { name: "Grade 12", numericLevel: 12 },
] as const;

export const SECTION_NAME_REGEX = /^[A-Z0-9_-]{1,16}$/;

export const academicSessionSchema = z
  .object({
    name: z.string().trim().min(2, "Session name is required.").max(120),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
    isCurrent: z.boolean().default(false),
    provisionStandardClasses: z.boolean().default(true),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: "End date must be on or after start date.",
    path: ["endDate"],
  });

export const schoolClassSchema = z.object({
  academicSessionId: z.string().uuid("Select a valid academic session."),
  name: z.string().trim().min(1, "Class name is required.").max(80),
  numericLevel: z.coerce.number().int().min(-5).max(20).default(0),
  description: z.string().trim().max(500).optional().or(z.literal("")),
});

export const sectionSchema = z.object({
  classId: z.string().uuid("Select a valid class."),
  name: z
    .string()
    .trim()
    .toUpperCase()
    .regex(
      SECTION_NAME_REGEX,
      "Section name must be 1–16 uppercase alphanumeric characters (A–Z, 0–9, _, -)."
    ),
  roomNumber: z.string().trim().max(32).optional().or(z.literal("")),
  capacity: z.coerce.number().int().min(1).max(200).optional(),
  classTeacherId: z.string().uuid().optional().or(z.literal("")),
});

export const createStudentSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(255),
  email: z.string().trim().email("Valid email is required.").max(255),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
  studentCode: z.string().trim().min(2, "Student ID is required.").max(50),
  academicSessionId: z.string().uuid("Select an academic session."),
  classId: z.string().uuid("Select a class."),
  sectionId: z.string().uuid("Select a section."),
  rollNumber: z.coerce.number().int().min(1, "Roll number must be positive."),
  guardianName: z.string().trim().max(255).optional().or(z.literal("")),
  guardianPhone: z.string().trim().max(50).optional().or(z.literal("")),
  guardianRelationship: z.string().trim().max(64).optional().or(z.literal("")),
  phone: z.string().trim().max(50).optional().or(z.literal("")),
  dateOfBirth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date of birth must use YYYY-MM-DD format.")
    .optional()
    .or(z.literal("")),
  alternativeAttendanceOnly: z.boolean().default(false),
});

export const updateStudentSchema = z.object({
  studentId: z.string().uuid(),
  fullName: z.string().trim().min(2).max(255),
  guardianName: z.string().trim().max(255).optional().or(z.literal("")),
  guardianPhone: z.string().trim().max(50).optional().or(z.literal("")),
  guardianRelationship: z.string().trim().max(64).optional().or(z.literal("")),
  phone: z.string().trim().max(50).optional().or(z.literal("")),
  dateOfBirth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date of birth must use YYYY-MM-DD format.")
    .optional()
    .or(z.literal("")),
  alternativeAttendanceOnly: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const transferStudentSchema = z.object({
  studentId: z.string().uuid(),
  targetAcademicSessionId: z.string().uuid("Select target academic session."),
  targetClassId: z.string().uuid("Select target class."),
  targetSectionId: z.string().uuid("Select target section."),
  newRollNumber: z.coerce.number().int().min(1, "Roll number must be positive."),
  transitionType: z.enum(["promoted", "transferred"]),
  remarks: z.string().trim().max(500).optional().or(z.literal("")),
});

export const createTeacherSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(255),
  email: z.string().trim().email("Valid email is required.").max(255),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
  employeeCode: z.string().trim().min(2, "Employee ID is required.").max(50),
  department: z.string().trim().max(120).optional().or(z.literal("")),
  designation: z.string().trim().max(120).optional().or(z.literal("")),
  phone: z.string().trim().max(50).optional().or(z.literal("")),
});

export const teacherAssignmentSchema = z.object({
  teacherId: z.string().uuid("Select a valid teacher."),
  sectionId: z.string().uuid("Select a valid section."),
  subjectName: z.string().trim().max(120).optional().or(z.literal("")),
  isPrimaryClassTeacher: z.boolean().default(false),
});
