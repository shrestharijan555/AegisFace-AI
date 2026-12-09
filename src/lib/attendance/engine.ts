import { siteConfig } from "@/config/site";
import { formatSchoolTime } from "@/lib/utils";
import type { AttendanceStatus } from "@/types";

export const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Parses a 24-hour HH:MM string into minutes since midnight.
 */
export function parseHHMMToMinutes(hhmm: string): number {
  if (!HHMM_REGEX.test(hhmm)) {
    throw new Error(`Invalid HH:MM time value: ${hhmm}`);
  }
  const [hoursStr, minutesStr] = hhmm.split(":");
  return Number(hoursStr) * 60 + Number(minutesStr);
}

/**
 * Classifies a UTC check-in timestamp as "present" (<= cutoff) or "late" (> cutoff)
 * in the school timezone (default: Asia/Kathmandu).
 */
export function classifyCheckInStatus(
  checkInUtc: Date,
  lateCutoffHHMM: string = siteConfig.defaultLateCutoff,
  timeZone: string = siteConfig.defaultTimezone
): Extract<AttendanceStatus, "present" | "late"> {
  const localHHMM = formatSchoolTime(checkInUtc, timeZone);
  const checkInMinutes = parseHHMMToMinutes(localHHMM);
  const cutoffMinutes = parseHHMMToMinutes(lateCutoffHHMM);
  return checkInMinutes <= cutoffMinutes ? "present" : "late";
}

/**
 * Calculates non-negative attendance duration in whole minutes.
 */
export function calculateDurationMinutes(checkInUtc: Date, checkOutUtc: Date): number {
  const diffMs = checkOutUtc.getTime() - checkInUtc.getTime();
  if (diffMs < 0) {
    throw new Error("Check-out time cannot be earlier than check-in time.");
  }
  return Math.round(diffMs / 60000);
}

/**
 * Builds a deterministic, collision-resistant daily attendance code.
 */
export function generateAttendanceCode(dateIso: string, subjectUserId: string): string {
  const compactDate = dateIso.replace(/-/g, "");
  const shortId = subjectUserId.replace(/-/g, "").slice(0, 10).toUpperCase();
  return `ATT-${compactDate}-${shortId}`;
}
