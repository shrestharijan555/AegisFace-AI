import { describe, expect, it } from "vitest";
import {
  calculateDurationMinutes,
  classifyCheckInStatus,
  generateAttendanceCode,
  parseHHMMToMinutes,
} from "@/lib/attendance/engine";
import {
  createScheduleSchema,
  openSessionSchema,
  updateCutoffSettingSchema,
} from "@/lib/attendance/validation";
import { signFaceServicePayload } from "@/lib/face-client/client";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { parseEnv } from "@/config/env";

describe("Phase 6 — Core Attendance Engine (Asia/Kathmandu)", () => {
  it("classifies 09:15 NPT as present and 09:16 NPT as late", () => {
    const onTime = new Date("2026-05-10T03:30:00.000Z");
    const oneMinLate = new Date("2026-05-10T03:31:00.000Z");

    expect(classifyCheckInStatus(onTime, "09:15")).toBe("present");
    expect(classifyCheckInStatus(oneMinLate, "09:15")).toBe("late");
    expect(classifyCheckInStatus(oneMinLate, "09:30")).toBe("present");
  });

  it("computes valid attendance durations and rejects checkout before checkin", () => {
    const checkIn = new Date("2026-05-10T03:15:00.000Z");
    const checkOut = new Date("2026-05-10T09:45:00.000Z");

    expect(calculateDurationMinutes(checkIn, checkOut)).toBe(390);
    expect(() => calculateDurationMinutes(checkOut, checkIn)).toThrow();
  });

  it("validates HH:MM parsing, attendance codes, and schedule schemas", () => {
    expect(parseHHMMToMinutes("09:15")).toBe(555);
    expect(() => parseHHMMToMinutes("25:99")).toThrow();

    const code = generateAttendanceCode(
      "2026-05-10",
      "10000000-0000-4000-8000-000000000001"
    );
    expect(code).toBe("ATT-20260510-1000000000");

    const uuid = "11111111-1111-4111-8111-111111111111";
    expect(
      createScheduleSchema.safeParse({
        academicSessionId: uuid,
        name: "Morning Shift",
        startTime: "09:00",
        lateCutoffTime: "09:15",
        endTime: "16:00",
      }).success
    ).toBe(true);

    expect(
      createScheduleSchema.safeParse({
        academicSessionId: uuid,
        name: "Invalid Shift",
        startTime: "10:00",
        lateCutoffTime: "09:15",
        endTime: "16:00",
      }).success
    ).toBe(false);

    expect(
      openSessionSchema.safeParse({
        academicSessionId: uuid,
        classId: uuid,
        sectionId: uuid,
        sessionDate: "2026-05-10",
        lateCutoffTime: "09:15",
      }).success
    ).toBe(true);

    expect(
      updateCutoffSettingSchema.safeParse({ defaultLateCutoff: "09:20" }).success
    ).toBe(true);
    expect(
      updateCutoffSettingSchema.safeParse({ defaultLateCutoff: "9:20" }).success
    ).toBe(false);
  });
});

describe("Phase 7 & 11 — HMAC Service Signing, Rate Limiting & Auto-Mark Safety Gate", () => {
  it("produces deterministic HMAC-SHA256 signatures for Next.js -> FastAPI requests", () => {
    const rawBody = JSON.stringify({ frame_base64: "sample" });
    const sig1 = signFaceServicePayload(rawBody, "super-secret-key-1234", 1700000000);
    const sig2 = signFaceServicePayload(rawBody, "super-secret-key-1234", 1700000000);
    const sigTampered = signFaceServicePayload(
      rawBody + " ",
      "super-secret-key-1234",
      1700000000
    );

    expect(sig1.timestamp).toBe("1700000000");
    expect(sig1.signature).toHaveLength(64);
    expect(sig1.signature).toBe(sig2.signature);
    expect(sig1.signature).not.toBe(sigTampered.signature);
  });

  it("enforces sliding-window rate limits cleanly", () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("keeps unattended automatic facial attendance disabled by default", () => {
    const defaultEnv = parseEnv({ NODE_ENV: "test" });
    expect(defaultEnv.ENABLE_AUTO_FACE_ATTENDANCE).toBe("false");

    const enabledEnv = parseEnv({
      NODE_ENV: "test",
      ENABLE_AUTO_FACE_ATTENDANCE: "true",
    });
    expect(enabledEnv.ENABLE_AUTO_FACE_ATTENDANCE).toBe("true");
  });
});
