import crypto from "crypto";
import { env } from "@/config/env";

// Tuned for Render Free cold starts (30-60s) without hanging indefinitely
export const FACE_SERVICE_HEALTH_TIMEOUT_MS = 10_000;
export const FACE_SERVICE_POST_TIMEOUT_MS = 45_000;

export class FaceServiceError extends Error {
  readonly kind: "timeout" | "auth" | "client" | "unavailable";
  readonly statusCode: number;

  constructor(
    message: string,
    kind: "timeout" | "auth" | "client" | "unavailable",
    statusCode: number
  ) {
    super(message);
    this.name = "FaceServiceError";
    this.kind = kind;
    this.statusCode = statusCode;
  }
}

export interface FaceBoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DetectResponse {
  valid: boolean;
  face_count: number;
  issues: string[];
  faces: Array<
    FaceBoundingBox & {
      blur_variance: number;
      brightness: number;
      quality_score: number;
    }
  >;
}

export interface EnrollResponse {
  encrypted_template: string;
  template_hash: string;
  algorithm_version: string;
  samples_count: number;
  quality_score: number;
}

export interface RecognizeMatch {
  bbox: FaceBoundingBox;
  decision: "auto_matched" | "needs_verification" | "unrecognized" | "low_quality";
  user_id: string | null;
  confidence: number;
  margin: number;
}

export interface RecognizeResponse {
  face_count: number;
  matches: RecognizeMatch[];
  message: string;
}

export function signFaceServicePayload(
  rawBody: string,
  sharedSecret: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000)
): { timestamp: string; signature: string } {
  const ts = String(timestampSeconds);
  const signature = crypto
    .createHmac("sha256", sharedSecret)
    .update(`${ts}.${rawBody}`)
    .digest("hex");
  return { timestamp: ts, signature };
}

function getServiceConfig(): { baseUrl: string; sharedSecret: string } {
  const baseUrl = (env.FACE_SERVICE_URL || "http://127.0.0.1:8001").replace(/\/$/, "");
  const configuredSecret = env.FACE_SERVICE_SHARED_SECRET?.trim() ?? "";
  const sharedSecret =
    configuredSecret ||
    (env.NODE_ENV === "production"
      ? ""
      : "dev-only-aegisface-shared-secret-change-me");

  if (!sharedSecret) {
    throw new Error("FACE_SERVICE_SHARED_SECRET is not configured.");
  }

  return { baseUrl, sharedSecret };
}

async function postFaceService<T>(path: string, body: unknown): Promise<T> {
  const { baseUrl, sharedSecret } = getServiceConfig();
  const rawBody = JSON.stringify(body);
  const { timestamp, signature } = signFaceServicePayload(rawBody, sharedSecret);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Aegis-Timestamp": timestamp,
        "X-Aegis-Signature": signature,
      },
      body: rawBody,
      signal: AbortSignal.timeout(FACE_SERVICE_POST_TIMEOUT_MS),
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError")
    ) {
      throw new FaceServiceError(
        "Face recognition service timed out while waking up. Please retry in a few seconds.",
        "timeout",
        504
      );
    }
    throw new FaceServiceError(
      "Face recognition service is currently unreachable.",
      "unavailable",
      503
    );
  }

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => ({}))) as {
      detail?: string;
    };
    const message =
      errPayload.detail ?? `Face recognition service error (HTTP ${response.status}).`;
    if (response.status === 401 || response.status === 403) {
      throw new FaceServiceError(message, "auth", response.status);
    }
    if (response.status >= 400 && response.status < 500) {
      throw new FaceServiceError(message, "client", response.status);
    }
    throw new FaceServiceError(message, "unavailable", response.status);
  }

  return (await response.json()) as T;
}

export async function checkFaceServiceHealth(): Promise<{
  available: boolean;
  algorithmVersion?: string;
}> {
  try {
    const { baseUrl } = getServiceConfig();
    const res = await fetch(`${baseUrl}/health`, {
      signal: AbortSignal.timeout(FACE_SERVICE_HEALTH_TIMEOUT_MS),
    });
    if (!res.ok) return { available: false };
    const data = (await res.json()) as { algorithm_version?: string };
    return { available: true, algorithmVersion: data.algorithm_version };
  } catch {
    return { available: false };
  }
}

export async function detectFaceFrame(
  frameBase64: string,
  allowMultiple = false
): Promise<DetectResponse> {
  return postFaceService<DetectResponse>("/v1/detect", {
    frame_base64: frameBase64,
    allow_multiple: allowMultiple,
  });
}

export async function enrollFaceFrames(
  framesBase64: string[]
): Promise<EnrollResponse> {
  return postFaceService<EnrollResponse>("/v1/enroll", {
    frames_base64: framesBase64,
  });
}

export async function recognizeFaceFrame(params: {
  frameBase64: string;
  multiFace?: boolean;
  candidates: Array<{
    user_id: string;
    encrypted_template: string;
    template_hash: string;
  }>;
}): Promise<RecognizeResponse> {
  return postFaceService<RecognizeResponse>("/v1/recognize", {
    frame_base64: params.frameBase64,
    multi_face: Boolean(params.multiFace),
    candidates: params.candidates,
  });
}
