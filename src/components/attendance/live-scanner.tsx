"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  ScanFace,
  Users,
} from "lucide-react";
import {
  closeAttendanceSessionAction,
  markManualAttendanceAction,
} from "@/app/actions/attendance";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface RosterStudent {
  userId: string;
  fullName: string;
  studentCode: string;
  rollNumber: number;
  alternativeAttendanceOnly: boolean;
  markedStatus: string | null;
}

interface OpenSessionOption {
  id: string;
  label: string;
  sessionDate: string;
  lateCutoffTime: string;
  roster: RosterStudent[];
}

interface RecognitionMatch {
  bbox: { x: number; y: number; w: number; h: number };
  decision: "auto_matched" | "needs_verification" | "unrecognized" | "low_quality";
  userId: string | null;
  fullName: string | null;
  studentCode: string | null;
  confidence: number;
  margin: number;
  attendanceOutcome: "marked" | "already_marked" | "review_required" | "none";
  recordedStatus: "present" | "late" | "absent" | "excused" | null;
  checkInTimeLabel?: string | null;
}

export function formatOverlayLines(m: RecognitionMatch): {
  title: string;
  subtitle: string;
  color: string;
} {
  if (!m.fullName || m.decision === "unrecognized") {
    return {
      title: "Unknown person",
      subtitle: "Not recognized",
      color: "#ef4444",
    };
  }
  if (m.decision === "low_quality") {
    return {
      title: "Hold still",
      subtitle: "Low image quality",
      color: "#f59e0b",
    };
  }
  if (m.attendanceOutcome === "marked" || m.attendanceOutcome === "already_marked") {
    const statusLabel =
      m.recordedStatus === "late"
        ? "Late"
        : m.recordedStatus === "excused"
        ? "Excused"
        : "Present";
    const timeSuffix = m.checkInTimeLabel ? ` · ${m.checkInTimeLabel}` : "";
    return {
      title: m.fullName,
      subtitle: `${statusLabel}${timeSuffix}`,
      color: m.recordedStatus === "late" ? "#f59e0b" : "#10b981",
    };
  }
  return {
    title: m.fullName,
    subtitle: "Awaiting teacher verification",
    color: "#f59e0b",
  };
}

export function LiveAttendanceScanner({
  sessions,
  initialSessionId,
  serviceAvailable,
}: {
  sessions: OpenSessionOption[];
  initialSessionId?: string;
  serviceAvailable: boolean;
}) {
  const router = useRouter();
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const overlayRef = React.useRef<HTMLCanvasElement>(null);
  const captureRef = React.useRef<HTMLCanvasElement>(null);
  const streamRef = React.useRef<MediaStream | null>(null);

  const [selectedSessionId, setSelectedSessionId] = React.useState(
    initialSessionId || sessions[0]?.id || ""
  );
  const [multiFace, setMultiFace] = React.useState(true);
  const [facingMode, setFacingMode] = React.useState<"user" | "environment">("user");
  const [devices, setDevices] = React.useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = React.useState("");
  const [cameraActive, setCameraActive] = React.useState(false);
  const [cameraError, setCameraError] = React.useState<string | null>(null);
  const [scanning, setScanning] = React.useState(false);
  const [closingSession, setClosingSession] = React.useState(false);
  const [statusMessage, setStatusMessage] = React.useState<string>(
    "Start the camera and click Scan Frame to recognize consenting students."
  );
  const [matches, setMatches] = React.useState<RecognitionMatch[]>([]);
  const [confirmingId, setConfirmingId] = React.useState<string | null>(null);
  const [localMarkedIds, setLocalMarkedIds] = React.useState<Record<string, string>>({});

  const currentSession = sessions.find((s) => s.id === selectedSessionId) ?? sessions[0];

  const stopCamera = React.useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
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
          "Camera access is unavailable. Use HTTPS or localhost, or switch to Manual Roll Call."
        );
        return;
      }
      const mode = overrideFacing ?? facingMode;
      const devId = overrideDeviceId ?? selectedDeviceId;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: devId
            ? { deviceId: { exact: devId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraActive(true);
        if (navigator.mediaDevices.enumerateDevices) {
          const all = await navigator.mediaDevices.enumerateDevices();
          setDevices(all.filter((d) => d.kind === "videoinput"));
        }
      } catch {
        setCameraError(
          "Camera permission denied or no camera found. You can mark attendance manually without penalty."
        );
      }
    },
    [facingMode, selectedDeviceId, stopCamera]
  );

  const drawOverlay = React.useCallback((nextMatches: RecognitionMatch[]) => {
    const video = videoRef.current;
    const canvas = overlayRef.current;
    if (!video || !canvas) return;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const m of nextMatches) {
      const { title, subtitle, color } = formatOverlayLines(m);

      // Bounding box
      ctx.lineWidth = 3;
      ctx.strokeStyle = color;
      ctx.strokeRect(m.bbox.x, m.bbox.y, m.bbox.w, m.bbox.h);

      // Readable dark badge above bounding box
      ctx.font = "600 14px system-ui, -apple-system, sans-serif";
      const titleW = ctx.measureText(title).width;
      ctx.font = "500 12px system-ui, -apple-system, sans-serif";
      const subW = ctx.measureText(subtitle).width;
      const pillW = Math.max(titleW, subW) + 18;
      const pillH = 38;
      const pillX = Math.max(4, Math.min(m.bbox.x, canvas.width - pillW - 4));
      const pillY = m.bbox.y > pillH + 6 ? m.bbox.y - pillH - 6 : m.bbox.y + m.bbox.h + 6;

      ctx.fillStyle = "rgba(9, 9, 11, 0.86)";
      ctx.fillRect(pillX, pillY, pillW, pillH);
      ctx.fillStyle = color;
      ctx.fillRect(pillX, pillY, 4, pillH);

      ctx.fillStyle = "#ffffff";
      ctx.font = "600 14px system-ui, -apple-system, sans-serif";
      ctx.fillText(title, pillX + 10, pillY + 16);

      ctx.fillStyle = "#d4d4d8";
      ctx.font = "500 12px system-ui, -apple-system, sans-serif";
      ctx.fillText(subtitle, pillX + 10, pillY + 32);
    }
  }, []);

  const captureAndRecognize = async () => {
    if (!videoRef.current || !captureRef.current || !selectedSessionId) return;
    const video = videoRef.current;
    const canvas = captureRef.current;
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frameBase64 = canvas.toDataURL("image/jpeg", 0.82);

    setScanning(true);
    setStatusMessage("Scanning faces in memory (no photo is saved)...");
    try {
      const res = await fetch("/api/face/recognize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          attendanceSessionId: selectedSessionId,
          frameBase64,
          multiFace,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage(data.error ?? "Recognition request failed.");
        return;
      }
      const nextMatches = (data.matches ?? []) as RecognitionMatch[];
      setMatches(nextMatches);
      drawOverlay(nextMatches);
      for (const m of nextMatches) {
        if (
          m.userId &&
          (m.attendanceOutcome === "marked" || m.attendanceOutcome === "already_marked")
        ) {
          setLocalMarkedIds((prev) => ({
            ...prev,
            [m.userId!]: m.recordedStatus ?? "present",
          }));
        }
      }
      setStatusMessage(data.message ?? "Scan completed.");
    } catch {
      setStatusMessage(
        "Could not reach the recognition service. Use manual attendance below as fallback."
      );
    } finally {
      setScanning(false);
    }
  };

  const confirmMatch = async (
    studentUserId: string,
    studentName: string,
    status: "present" | "late",
    isFaceVerified: boolean
  ) => {
    if (!selectedSessionId) return;
    setConfirmingId(studentUserId);
    const fd = new FormData();
    fd.set("attendanceSessionId", selectedSessionId);
    fd.set("studentUserId", studentUserId);
    fd.set("status", status);
    fd.set("verificationMethod", isFaceVerified ? "face_manual_verified" : "manual_entry");
    fd.set(
      "remarks",
      isFaceVerified
        ? "Teacher confirmed live camera recognition match"
        : "Marked manually from live attendance cockpit"
    );
    const res = await markManualAttendanceAction(fd);
    setConfirmingId(null);

    if (res.success) {
      const nowLabel = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kathmandu",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(new Date());

      setLocalMarkedIds((prev) => ({ ...prev, [studentUserId]: status }));
      setMatches((prev) => {
        const updated = prev.map((m) =>
          m.userId === studentUserId
            ? {
                ...m,
                attendanceOutcome: "marked" as const,
                recordedStatus: status,
                checkInTimeLabel: nowLabel,
              }
            : m
        );
        drawOverlay(updated);
        return updated;
      });
      setStatusMessage(`Marked ${studentName} as ${status} (${nowLabel} NPT).`);
      router.refresh();
    } else {
      setStatusMessage(res.error ?? "Could not record attendance.");
    }
  };

  const handleCloseSession = async () => {
    if (!currentSession) return;
    const unmarkedCount = currentSession.roster.filter(
      (r) => !(localMarkedIds[r.userId] ?? r.markedStatus)
    ).length;

    const confirmed = window.confirm(
      `Close ${currentSession.label}? ${unmarkedCount} unmarked student(s) will be automatically marked Absent.`
    );
    if (!confirmed) return;

    setClosingSession(true);
    stopCamera();
    const res = await closeAttendanceSessionAction(currentSession.id);
    setClosingSession(false);

    if (res.success) {
      setStatusMessage(
        `Session closed cleanly (${res.data?.autoMarkedAbsent ?? 0} unmarked student(s) marked absent).`
      );
      router.refresh();
    } else {
      setStatusMessage(res.error ?? "Could not close attendance session.");
    }
  };

  const roster = currentSession?.roster ?? [];
  const markedCount = roster.filter((r) => Boolean(localMarkedIds[r.userId] ?? r.markedStatus)).length;
  const unmarkedStudents = roster.filter((r) => !(localMarkedIds[r.userId] ?? r.markedStatus));

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {/* Left 2 Columns: Live Camera Preview & Controls */}
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ScanFace className="size-4" />
                Live Classroom Camera
              </CardTitle>
              {currentSession && (
                <CardDescription>
                  {currentSession.label} • {currentSession.sessionDate} • Late cutoff{" "}
                  {currentSession.lateCutoffTime} NPT
                </CardDescription>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">
                {markedCount}/{roster.length} Marked
              </Badge>
              <Badge variant={serviceAvailable ? "secondary" : "destructive"}>
                {serviceAvailable ? "Camera AI Online" : "Camera AI Offline"}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label="Select attendance session"
                value={selectedSessionId}
                onChange={(e) => {
                  setSelectedSessionId(e.target.value);
                  setMatches([]);
                }}
                className="h-9 min-w-56 flex-1 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label} ({s.sessionDate} • Cutoff {s.lateCutoffTime})
                  </option>
                ))}
              </select>

              {devices.length > 1 && (
                <select
                  aria-label="Select camera device"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    setSelectedDeviceId(e.target.value);
                    if (cameraActive) void startCamera(facingMode, e.target.value);
                  }}
                  className="h-9 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-950"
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
                onClick={() => {
                  const next = facingMode === "user" ? "environment" : "user";
                  setFacingMode(next);
                  setSelectedDeviceId("");
                  if (cameraActive) void startCamera(next, "");
                }}
                className="h-9 text-xs"
              >
                <RefreshCw className="size-3.5" />
                {facingMode === "user" ? "Front" : "Rear"}
              </Button>

              <label className="flex items-center gap-1.5 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={multiFace}
                  onChange={(e) => setMultiFace(e.target.checked)}
                />
                <Users className="size-3.5" />
                Multi-face
              </label>
            </div>

            {cameraError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {cameraError}
              </div>
            )}

            <div className="relative aspect-video overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 dark:border-zinc-800">
              <video
                ref={videoRef}
                muted
                playsInline
                className="h-full w-full object-cover"
              />
              <canvas
                ref={overlayRef}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />
              <canvas ref={captureRef} className="hidden" />
              {!cameraActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-zinc-400">
                  <CameraOff className="size-8" />
                  <p className="text-xs">Camera off — live frames are processed in memory only</p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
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
                      disabled={scanning || !selectedSessionId}
                      onClick={captureAndRecognize}
                    >
                      {scanning ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <ScanFace className="size-4" />
                      )}
                      Scan Frame
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={stopCamera}>
                      Stop Camera
                    </Button>
                  </>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={closingSession || !currentSession}
                  onClick={handleCloseSession}
                >
                  {closingSession ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Lock className="size-3.5" />
                  )}
                  Close Session
                </Button>
              </div>
              <p role="status" className="text-xs text-zinc-500">
                {statusMessage}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Right Column: Recognition Queue + Unmarked Students */}
      <div className="space-y-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Detected &amp; Verification Queue</CardTitle>
            <CardDescription>
              High-confidence and uncertain matches require teacher confirmation
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {matches.length === 0 ? (
              <p className="text-xs text-zinc-500">
                Click <strong>Scan Frame</strong> to detect students in front of the camera.
              </p>
            ) : (
              matches.map((m, idx) => {
                const { title, subtitle } = formatOverlayLines(m);
                const isMarked =
                  m.attendanceOutcome === "marked" || m.attendanceOutcome === "already_marked";

                return (
                  <div
                    key={`${m.userId ?? "unknown"}-${idx}`}
                    className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium">{title}</p>
                        <p className="text-xs text-zinc-500">
                          {m.studentCode ? `${m.studentCode} • ` : ""}
                          {subtitle}
                        </p>
                      </div>
                      {isMarked ? (
                        <Badge variant="secondary" className="gap-1 text-[10px]">
                          <CheckCircle2 className="size-3" />
                          Recorded
                        </Badge>
                      ) : m.userId ? (
                        <Badge variant="outline" className="text-[10px]">
                          Verify
                        </Badge>
                      ) : (
                        <Badge variant="destructive" className="text-[10px]">
                          Unknown
                        </Badge>
                      )}
                    </div>

                    {m.attendanceOutcome === "review_required" && m.userId && m.fullName && (
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          disabled={confirmingId === m.userId}
                          onClick={() =>
                            void confirmMatch(m.userId!, m.fullName!, "present", true)
                          }
                          className="h-7 flex-1 text-xs"
                        >
                          <Check className="size-3" />
                          Present
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={confirmingId === m.userId}
                          onClick={() =>
                            void confirmMatch(m.userId!, m.fullName!, "late", true)
                          }
                          className="h-7 flex-1 text-xs"
                        >
                          <Clock className="size-3" />
                          Late
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Still Not Marked ({unmarkedStudents.length})
            </CardTitle>
            <CardDescription>
              Quick manual fallback for non-biometric or unmarked students
            </CardDescription>
          </CardHeader>
          <CardContent className="max-h-72 space-y-2 overflow-y-auto">
            {unmarkedStudents.length === 0 ? (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">
                All enrolled students in this section are marked.
              </p>
            ) : (
              unmarkedStudents.map((s) => (
                <div
                  key={s.userId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 px-2.5 py-2 text-xs dark:border-zinc-800"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      #{s.rollNumber} {s.fullName}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      {s.studentCode}
                      {s.alternativeAttendanceOnly ? " • Manual Only" : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={confirmingId === s.userId}
                    onClick={() => void confirmMatch(s.userId, s.fullName, "present", false)}
                    className="h-7 shrink-0 px-2 text-xs"
                  >
                    Mark Present
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
