import type { AccountStatus, UserRole } from "@/config/roles";

export type AttendanceStatus = "present" | "late" | "absent" | "excused";

export type AttendanceRequestStatus = "pending" | "approved" | "rejected";

export type VerificationMethod =
  | "face_auto"
  | "face_manual_verified"
  | "manual_entry"
  | "manual_corrected"
  | "request_approved"
  | "session_close_auto";

export interface AppUser {
  id: string;
  supabaseAuthId: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  status: AccountStatus;
  avatarUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ActionResult<T = void> {
  success: boolean;
  data?: T;
  error?: string;
}
