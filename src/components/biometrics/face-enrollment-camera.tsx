"use client";

import * as React from "react";
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { enrollFaceTemplateAction } from "@/app/actions/biometrics";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface FaceEnrollmentResult {
  qualityScore: number;
  samplesCount: number;
}

interface FaceEnrollmentCameraProps {
  targetUserId: string;
  studentName?: string;
  maxSamples?: number;
  onSuccess?: (result: FaceEnrollmentResult) => void;
  onError?: (message: string) => void;
}

export function FaceEnrollmentCamera({
  targetUserId,
  studentName,
  maxSamples = 3,
  onSuccess,
  onError,
}: FaceEnrollmentCameraProps) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const streamRef = React.useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = React.useState<"user" | "environment">("user");
  const [devices, setDevices] = React.useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = React.useState<string>("");
  const [cameraActive, setCameraActive] = React.useState(false);
  const [cameraError, setCameraError] = React.useState<string | null>(null);
  const [checkingFrame, setCheckingFrame] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [samples, setSamples] = React.useState<string[]>([]);
  const [guidance, setGuidance] = React.useState<{
    type: "info" | "warning" | "success" | "error";
    text: string;
  }>({
    type: "info",
    text: "Start the camera, center the student's face inside the oval guide, and capture up to 3 clear samples.",
  });

  const stopCamera = React.useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  React.useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const startCamera = React.useCallback(
    async (overrideFacing?: "user" | "environment", overrideDeviceId?: string) => {
      stopCamera();
      setCameraError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          "Camera access is unavailable in this browser. Use HTTPS or localhost, or select manual attendance."
        );
        return;
      }

      const mode = overrideFacing ?? facingMode;
      const devId = overrideDeviceId ?? selectedDeviceId;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: devId
            ? { deviceId: { exact: devId }, width: { ideal: 640 }, height: { ideal: 480 } }
            : { facingMode: mode, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);
        setGuidance({
          type: "info",
          text: "Face guide ready. Look directly at the camera in even lighting, then click Capture Sample.",
        });

        if (navigator.mediaDevices.enumerateDevices) {
          const all = await navigator.mediaDevices.enumerateDevices();
          setDevices(all.filter((d) => d.kind === "videoinput"));
        }
      } catch {
        setCameraError(
          "Camera permission was denied or no camera was detected. You can retry after allowing access or use manual attendance."
        );
      }
    },
    [facingMode, selectedDeviceId, stopCamera]
  );

  const toggleFacingMode = () => {
    const next = facingMode === "user" ? "environment" : "user";
    setFacingMode(next);
    setSelectedDeviceId("");
    if (cameraActive) {
      void startCamera(next, "");
    }
  };

  const captureAndValidateSample = async () => {
    if (
      checkingFrame ||
      submitting ||
      !videoRef.current ||
      !canvasRef.current ||
      samples.length >= maxSamples
    ) {
      return;
    }
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frameBase64 = canvas.toDataURL("image/jpeg", 0.86);

    setCheckingFrame(true);
    setGuidance({ type: "info", text: "Checking face visibility, focus, and lighting..." });

    try {
      const res = await fetch("/api/face/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frameBase64, allowMultiple: false }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        valid?: boolean;
        face_count?: number;
        issues?: string[];
        error?: string;
      };

      if (!res.ok) {
        setGuidance({
          type: "error",
          text: data.error ?? "Face quality check failed. Ensure the recognition service is running.",
        });
        return;
      }

      if (!data.valid) {
        const issueText =
          data.issues && data.issues.length > 0
            ? data.issues.join(" ")
            : data.face_count === 0
            ? "No face detected. Move closer and face the camera."
            : "Multiple faces or low quality detected. Ensure only one person is in frame.";
        setGuidance({ type: "warning", text: issueText });
        return;
      }

      const nextCount = samples.length + 1;
      setSamples((prev) => [...prev, frameBase64]);
      setGuidance({
        type: "success",
        text:
          nextCount < maxSamples
            ? `Sample ${nextCount}/${maxSamples} captured cleanly. Capture ${maxSamples - nextCount} more sample${maxSamples - nextCount === 1 ? "" : "s"} to enable saving.`
            : `All ${maxSamples}/${maxSamples} clear samples captured. Click Save Face Enrollment to encrypt and store.`,
      });
    } catch {
      setGuidance({
        type: "error",
        text: "Could not reach the face quality check service. Please try again.",
      });
    } finally {
      setCheckingFrame(false);
    }
  };

  const resetSamples = () => {
    setSamples([]);
    setGuidance({
      type: "info",
      text: "Captured samples cleared. Reposition face in the guide and capture again.",
    });
  };

  const submitEnrollment = async () => {
    if (!targetUserId || samples.length === 0) return;
    setSubmitting(true);
    setGuidance({
      type: "info",
      text: "Generating encrypted face template (raw images are discarded immediately)...",
    });

    const res = await enrollFaceTemplateAction({
      targetUserId,
      framesBase64: samples,
    });
    setSubmitting(false);

    if (res.success && res.data) {
      setSamples([]);
      stopCamera();
      setGuidance({
        type: "success",
        text: `Face enrolled for ${studentName ?? "student"} (${res.data.samplesCount} sample${res.data.samplesCount === 1 ? "" : "s"}, quality ${Math.round(res.data.qualityScore * 100)}%).`,
      });
      onSuccess?.(res.data);
    } else {
      const errMsg = res.error ?? "Face enrollment failed. Please retake samples and try again.";
      setGuidance({ type: "error", text: errMsg });
      onError?.(errMsg);
    }
  };

  const progressPct = Math.round((samples.length / maxSamples) * 100);

  return (
    <div className="space-y-3">
      {cameraError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{cameraError}</span>
        </div>
      )}

      {/* Camera Selection Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {devices.length > 1 && (
            <select
              aria-label="Select camera"
              value={selectedDeviceId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedDeviceId(nextId);
                if (cameraActive) {
                  void startCamera(facingMode, nextId);
                }
              }}
              className="h-8 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950"
            >
              <option value="">Default Camera</option>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={toggleFacingMode}
            className="h-8 text-xs"
          >
            <RefreshCw className="size-3.5" />
            {facingMode === "user" ? "Front Camera" : "Rear Camera"}
          </Button>
        </div>

        <Badge variant="outline" className="text-[11px]">
          Samples: {samples.length} / {maxSamples}
        </Badge>
      </div>

      {/* Live Preview with Face Positioning Oval Guide */}
      <div className="relative aspect-video overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 dark:border-zinc-800">
        <video
          ref={videoRef}
          muted
          playsInline
          className="h-full w-full object-cover"
        />
        <canvas ref={canvasRef} className="hidden" />

        {cameraActive && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`h-52 w-40 rounded-full border-2 border-dashed transition-colors sm:h-60 sm:w-44 ${
                guidance.type === "success"
                  ? "border-emerald-400"
                  : guidance.type === "warning" || guidance.type === "error"
                  ? "border-amber-400"
                  : "border-white/75"
              }`}
            />
          </div>
        )}

        {!cameraActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-zinc-400">
            <CameraOff className="size-8" />
            <p className="text-xs">
              Camera preview off — raw photos are never saved to disk or database
            </p>
          </div>
        )}
      </div>

      {/* Progress Bar */}
      <div className="space-y-1">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
          <div
            className="h-full rounded-full bg-zinc-900 transition-all dark:bg-zinc-100"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <p
          role={guidance.type === "error" || guidance.type === "warning" ? "alert" : "status"}
          className={`flex items-center gap-1.5 text-xs ${
            guidance.type === "error"
              ? "text-rose-600 dark:text-rose-400"
              : guidance.type === "warning"
              ? "text-amber-600 dark:text-amber-400"
              : guidance.type === "success"
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-zinc-600 dark:text-zinc-400"
          }`}
        >
          {guidance.type === "success" && <CheckCircle2 className="size-3.5 shrink-0" />}
          {(guidance.type === "warning" || guidance.type === "error") && (
            <AlertCircle className="size-3.5 shrink-0" />
          )}
          <span>{guidance.text}</span>
        </p>
      </div>

      {/* Action Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {!cameraActive ? (
          <Button type="button" size="sm" onClick={() => void startCamera()}>
            <Camera className="size-4" />
            Start Camera
          </Button>
        ) : (
          <>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={checkingFrame || submitting || samples.length >= maxSamples}
              onClick={captureAndValidateSample}
            >
              {checkingFrame ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Camera className="size-4" />
              )}
              Capture Sample ({samples.length}/{maxSamples})
            </Button>

            {samples.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={checkingFrame || submitting}
                onClick={resetSamples}
              >
                <RotateCcw className="size-3.5" />
                Retake
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              disabled={
                submitting ||
                checkingFrame ||
                !targetUserId ||
                samples.length < maxSamples
              }
              onClick={submitEnrollment}
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ShieldCheck className="size-4" />
              )}
              Save Face Enrollment
            </Button>

            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={submitting}
              onClick={stopCamera}
            >
              Stop Camera
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
