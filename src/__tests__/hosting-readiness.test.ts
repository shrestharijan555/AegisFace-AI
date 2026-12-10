import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveDbPoolMax } from "@/db";
import { parseEnv } from "@/config/env";
import {
  detectFaceFrame,
  FACE_SERVICE_HEALTH_TIMEOUT_MS,
  FACE_SERVICE_POST_TIMEOUT_MS,
  FaceServiceError,
} from "@/lib/face-client/client";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Stage 2 Free Hosting Preparation Regression Tests", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses max: 25 DB pool locally and max: 3 on Vercel/Netlify serverless", () => {
    expect(resolveDbPoolMax({})).toBe(25);
    expect(resolveDbPoolMax({ NODE_ENV: "development" })).toBe(25);
    expect(resolveDbPoolMax({ VERCEL: "1" })).toBe(3);
    expect(resolveDbPoolMax({ VERCEL_ENV: "production" })).toBe(3);
    expect(resolveDbPoolMax({ VERCEL_ENV: "preview" })).toBe(3);
    expect(resolveDbPoolMax({ NETLIFY: "true" })).toBe(3);
    expect(resolveDbPoolMax({ AWS_LAMBDA_FUNCTION_NAME: "___netlify-server-handler" })).toBe(3);
  });

  it("configures Render-safe timeouts and distinguishes timeout, auth, and unreachable errors", async () => {
    expect(FACE_SERVICE_HEALTH_TIMEOUT_MS).toBeGreaterThanOrEqual(8_000);
    expect(FACE_SERVICE_HEALTH_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
    expect(FACE_SERVICE_POST_TIMEOUT_MS).toBe(45_000);

    // Timeout error -> FaceServiceError(kind='timeout', statusCode=504)
    const timeoutErr = new Error("The operation timed out");
    timeoutErr.name = "TimeoutError";
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(timeoutErr);

    await expect(detectFaceFrame("a".repeat(64), false)).rejects.toMatchObject({
      name: "FaceServiceError",
      kind: "timeout",
      statusCode: 504,
    });

    // Auth 401 -> FaceServiceError(kind='auth', statusCode=401)
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: "Unauthorized service request." }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    );

    await expect(detectFaceFrame("a".repeat(64), false)).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof FaceServiceError &&
        err.kind === "auth" &&
        err.statusCode === 401
    );

    // Network error -> FaceServiceError(kind='unavailable', statusCode=503)
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("fetch failed"));

    await expect(detectFaceFrame("a".repeat(64), false)).rejects.toMatchObject({
      name: "FaceServiceError",
      kind: "unavailable",
      statusCode: 503,
    });
  });

  it("exports maxDuration = 60 on /api/face/detect and /api/face/recognize only", () => {
    const detectRoute = readRepoFile("src/app/api/face/detect/route.ts");
    const recognizeRoute = readRepoFile("src/app/api/face/recognize/route.ts");
    expect(detectRoute).toContain("export const maxDuration = 60;");
    expect(recognizeRoute).toContain("export const maxDuration = 60;");
  });

  it("configures root render.yaml for Render Free 1-worker Python 3.12.9 without secrets", () => {
    const yaml = readRepoFile("render.yaml");
    expect(yaml).toContain("type: web");
    expect(yaml).toContain("runtime: python");
    expect(yaml).toContain("plan: free");
    expect(yaml).toContain("rootDir: face-service");
    expect(yaml).toContain("buildCommand: pip install -r requirements.txt");
    expect(yaml).toContain(
      "startCommand: uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1"
    );
    expect(yaml).toContain("healthCheckPath: /health");
    expect(yaml).toContain("key: PYTHON_VERSION");
    expect(yaml).toContain("value: 3.12.9");
    expect(yaml).toContain("key: FACE_SERVICE_ENV");
    expect(yaml).toContain("value: production");
    expect(yaml).toContain("key: FACE_SERVICE_SHARED_SECRET");
    expect(yaml).toContain("key: BIOMETRIC_ENCRYPTION_KEY");
    expect(yaml.match(/sync: false/g)?.length).toBe(2);
    expect(yaml).not.toContain("sb_secret_");
  });

  it("keeps ENABLE_AUTO_FACE_ATTENDANCE disabled by default", () => {
    expect(parseEnv({}).ENABLE_AUTO_FACE_ATTENDANCE).toBe("false");
  });
});
