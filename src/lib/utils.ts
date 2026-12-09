import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { siteConfig } from "@/config/site";

/**
 * Merges Tailwind CSS classes cleanly with conflict resolution.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Formats a UTC Date or ISO timestamp into a human-readable date string
 * in the configured school timezone (default: Asia/Kathmandu).
 */
export function formatSchoolDate(
  date: Date | string | number | null | undefined,
  timeZone: string = siteConfig.defaultTimezone
): string {
  if (!date) return "N/A";
  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "Invalid date";

  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(d);
}

/**
 * Formats a UTC Date or ISO timestamp into a 24-hour HH:mm time string
 * in the configured school timezone (default: Asia/Kathmandu).
 */
export function formatSchoolTime(
  date: Date | string | number | null | undefined,
  timeZone: string = siteConfig.defaultTimezone
): string {
  if (!date) return "—";
  const d = typeof date === "string" || typeof date === "number" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "Invalid time";

  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

/**
 * Returns YYYY-MM-DD for a given Date in the configured school timezone.
 */
export function getSchoolDateISO(
  date: Date = new Date(),
  timeZone: string = siteConfig.defaultTimezone
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

/**
 * Sanitizes CSV cell values to prevent spreadsheet formula injection
 * (Excel / Google Sheets / LibreOffice Calc).
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  const str = String(value);
  const formulaRisk = /^[=+\-@\t\r]/;
  const safe = formulaRisk.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
