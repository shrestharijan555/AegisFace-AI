import crypto from "crypto";
import { USER_ROLES, type UserRole } from "@/config/roles";

export interface DetectedImageType {
  mime: "image/jpeg" | "image/png" | "image/webp";
  ext: "jpg" | "png" | "webp";
}

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB
export const AVATAR_STORAGE_PREFIX = "avatars:";

/**
 * Validates actual file magic bytes rather than trusting client-supplied MIME types.
 * Supports JPEG, PNG, and WebP only.
 */
export function detectImageMimeFromBytes(
  bytes: Uint8Array
): DetectedImageType | null {
  if (bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }

  // WebP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: "image/webp", ext: "webp" };
  }

  return null;
}

/**
 * Constructs a private Supabase Storage path scoped strictly under the
 * authenticated Supabase Auth UUID (`auth.uid()`).
 */
export function buildAvatarStoragePath(
  supabaseAuthId: string,
  ext: DetectedImageType["ext"]
): string {
  const safeAuthId = supabaseAuthId.trim();
  if (!/^[0-9a-fA-F-]{36}$/.test(safeAuthId)) {
    throw new Error("Invalid Supabase Auth UUID for avatar ownership.");
  }
  return `${safeAuthId}/${crypto.randomUUID()}.${ext}`;
}

/**
 * Extracts the raw object path from a persisted `avatars:<path>` reference.
 */
export function extractAvatarStoragePath(storedValue: string | null | undefined): string | null {
  if (!storedValue || !storedValue.startsWith(AVATAR_STORAGE_PREFIX)) {
    return null;
  }
  const raw = storedValue.slice(AVATAR_STORAGE_PREFIX.length);
  if (!raw || raw.includes("..")) {
    return null;
  }
  return raw;
}

/**
 * Pure RBAC check for protected avatar delivery.
 */
export function canAccessUserAvatar(params: {
  requesterUserId: string;
  requesterRole: UserRole;
  targetUserId: string;
  targetStudentInAssignedSection: boolean;
}): boolean {
  if (params.requesterUserId === params.targetUserId) {
    return true;
  }
  if (params.requesterRole === USER_ROLES.ADMIN) {
    return true;
  }
  if (
    params.requesterRole === USER_ROLES.TEACHER &&
    params.targetStudentInAssignedSection
  ) {
    return true;
  }
  return false;
}
