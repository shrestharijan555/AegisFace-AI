export const USER_ROLES = {
  ADMIN: "admin",
  TEACHER: "teacher",
  STUDENT: "student",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const ACCOUNT_STATUSES = {
  PENDING_APPROVAL: "pending_approval",
  ACTIVE: "active",
  SUSPENDED: "suspended",
  INACTIVE: "inactive",
} as const;

export type AccountStatus = (typeof ACCOUNT_STATUSES)[keyof typeof ACCOUNT_STATUSES];

export const ROLE_HIERARCHY: Record<UserRole, number> = {
  admin: 3,
  teacher: 2,
  student: 1,
};

export const PERMISSIONS = {
  // User & Account Management
  MANAGE_TEACHERS: "users:manage_teachers",
  MANAGE_STUDENTS: "users:manage_students",
  APPROVE_STUDENT_REGISTRATIONS: "users:approve_student_registrations",
  VIEW_ASSIGNED_STUDENTS: "users:view_assigned_students",

  // Academic Management
  MANAGE_ACADEMICS: "academics:manage",
  VIEW_ASSIGNED_ACADEMICS: "academics:view_assigned",
  MANAGE_SCHEDULES: "academics:manage_schedules",

  // Attendance Operations
  OPERATE_FACIAL_RECOGNITION: "attendance:face_recognition",
  MARK_MANUAL_ATTENDANCE: "attendance:manual_mark",
  REVIEW_UNCERTAIN_MATCHES: "attendance:review_uncertain",
  CLOSE_ATTENDANCE_SESSION: "attendance:close_session",
  CORRECT_ATTENDANCE: "attendance:correct",
  VIEW_ALL_ATTENDANCE: "attendance:view_all",
  VIEW_SCOPED_ATTENDANCE: "attendance:view_scoped",
  VIEW_OWN_ATTENDANCE: "attendance:view_own",

  // Attendance Requests
  SUBMIT_OWN_ATTENDANCE_REQUEST: "requests:submit_own",
  REVIEW_STUDENT_REQUESTS: "requests:review_student",
  REVIEW_TEACHER_REQUESTS: "requests:review_teacher",

  // Biometrics & Privacy
  MANAGE_ALL_BIOMETRICS: "biometrics:manage_all",
  ENROLL_ASSIGNED_BIOMETRICS: "biometrics:enroll_assigned",
  MANAGE_OWN_BIOMETRIC_CONSENT: "biometrics:manage_own_consent",

  // Reports & Exports
  VIEW_ALL_REPORTS: "reports:view_all",
  VIEW_SCOPED_REPORTS: "reports:view_scoped",
  EXPORT_REPORTS: "reports:export",

  // System & Governance
  MANAGE_NOTIFICATIONS: "system:manage_notifications",
  VIEW_AUDIT_LOGS: "system:audit_logs",
  MANAGE_SETTINGS: "system:settings",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  admin: Object.values(PERMISSIONS),
  teacher: [
    PERMISSIONS.VIEW_ASSIGNED_STUDENTS,
    PERMISSIONS.VIEW_ASSIGNED_ACADEMICS,
    PERMISSIONS.OPERATE_FACIAL_RECOGNITION,
    PERMISSIONS.MARK_MANUAL_ATTENDANCE,
    PERMISSIONS.REVIEW_UNCERTAIN_MATCHES,
    PERMISSIONS.CLOSE_ATTENDANCE_SESSION,
    PERMISSIONS.CORRECT_ATTENDANCE,
    PERMISSIONS.VIEW_SCOPED_ATTENDANCE,
    PERMISSIONS.VIEW_OWN_ATTENDANCE,
    PERMISSIONS.SUBMIT_OWN_ATTENDANCE_REQUEST,
    PERMISSIONS.REVIEW_STUDENT_REQUESTS,
    PERMISSIONS.ENROLL_ASSIGNED_BIOMETRICS,
    PERMISSIONS.MANAGE_OWN_BIOMETRIC_CONSENT,
    PERMISSIONS.VIEW_SCOPED_REPORTS,
    PERMISSIONS.EXPORT_REPORTS,
  ],
  student: [
    PERMISSIONS.VIEW_OWN_ATTENDANCE,
    PERMISSIONS.SUBMIT_OWN_ATTENDANCE_REQUEST,
    PERMISSIONS.MANAGE_OWN_BIOMETRIC_CONSENT,
  ],
};

export function hasPermission(userRole: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[userRole]?.includes(permission) ?? false;
}

export function isAtLeastRole(userRole: UserRole, targetRole: UserRole): boolean {
  return (ROLE_HIERARCHY[userRole] ?? 0) >= (ROLE_HIERARCHY[targetRole] ?? 0);
}

/**
 * Enforces the invariant that no user (including teachers) may approve or reject
 * their own attendance request.
 */
export function canReviewAttendanceRequest(params: {
  reviewerRole: UserRole;
  reviewerUserId: string;
  subjectUserId: string;
  subjectRole: UserRole;
}): boolean {
  if (params.reviewerUserId === params.subjectUserId) {
    return false;
  }
  if (params.reviewerRole === USER_ROLES.ADMIN) {
    return true;
  }
  if (
    params.reviewerRole === USER_ROLES.TEACHER &&
    params.subjectRole === USER_ROLES.STUDENT
  ) {
    return true;
  }
  return false;
}
