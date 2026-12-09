"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  LogOut,
  Plus,
} from "lucide-react";
import {
  closeAttendanceSessionAction,
  markManualAttendanceAction,
  openAttendanceSessionAction,
  recordCheckOutAction,
} from "@/app/actions/attendance";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface SectionOption {
  sectionId: string;
  classId: string;
  academicSessionId: string;
  label: string;
}

interface RosterStudent {
  userId: string;
  studentCode: string;
  fullName: string;
  rollNumber: number;
  alternativeAttendanceOnly: boolean;
  recordId: string | null;
  status: "present" | "late" | "absent" | "excused" | null;
  checkInDisplay: string;
  checkOutDisplay: string;
  durationMinutes: number | null;
}

export function OpenSessionForm({
  sections,
  defaultDate,
  defaultCutoff,
}: {
  sections: SectionOption[];
  defaultDate: string;
  defaultCutoff: string;
}) {
  const router = useRouter();
  const [selectedSectionId, setSelectedSectionId] = React.useState("");
  const [isPending, setIsPending] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const selected = sections.find((s) => s.sectionId === selectedSectionId);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selected) return;
    setIsPending(true);
    setFeedback(null);
    const fd = new FormData(e.currentTarget);
    fd.set("academicSessionId", selected.academicSessionId);
    fd.set("classId", selected.classId);
    fd.set("sectionId", selected.sectionId);

    const res = await openAttendanceSessionAction(fd);
    setIsPending(false);
    if (res.success && res.data?.sessionId) {
      setFeedback({ type: "success", text: "Attendance session opened." });
      router.push(`/attendance?sessionId=${res.data.sessionId}`);
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Failed to open session." });
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {feedback && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "error"
              ? "text-xs text-rose-600 dark:text-rose-400"
              : "text-xs text-zinc-700 dark:text-zinc-300"
          }
        >
          {feedback.text}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-4">
        <select
          value={selectedSectionId}
          onChange={(e) => setSelectedSectionId(e.target.value)}
          required
          className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm sm:col-span-2 dark:border-zinc-800 dark:bg-zinc-950"
        >
          <option value="">Select Class &amp; Section</option>
          {sections.map((s) => (
            <option key={s.sectionId} value={s.sectionId}>
              {s.label}
            </option>
          ))}
        </select>
        <Input name="sessionDate" type="date" defaultValue={defaultDate} required />
        <Input
          name="lateCutoffTime"
          type="time"
          defaultValue={defaultCutoff}
          title="Late arrival cutoff (Nepal time)"
        />
      </div>
      <Button type="submit" size="sm" disabled={isPending || !selected}>
        {isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Open Attendance Session
      </Button>
    </form>
  );
}

export function SessionRosterTable({
  attendanceSessionId,
  sessionStatus,
  roster,
}: {
  attendanceSessionId: string;
  sessionStatus: "open" | "closed";
  roster: RosterStudent[];
}) {
  const router = useRouter();
  const [busyUser, setBusyUser] = React.useState<string | null>(null);
  const [closing, setClosing] = React.useState(false);
  const [correctionReasons, setCorrectionReasons] = React.useState<Record<string, string>>(
    {}
  );
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleMark = async (
    student: RosterStudent,
    status: "present" | "late" | "absent" | "excused"
  ) => {
    setBusyUser(student.userId);
    setFeedback(null);
    const fd = new FormData();
    fd.set("attendanceSessionId", attendanceSessionId);
    fd.set("studentUserId", student.userId);
    fd.set("status", status);
    const reason = correctionReasons[student.userId]?.trim() ?? "";
    if (reason) {
      fd.set("correctionReason", reason);
      fd.set("remarks", reason);
    }

    const res = await markManualAttendanceAction(fd);
    setBusyUser(null);
    if (res.success) {
      setFeedback({
        type: "success",
        text: `${student.fullName} marked ${status}${res.data?.isCorrection ? " (corrected)" : ""}.`,
      });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Failed to update attendance." });
    }
  };

  const handleCheckOut = async (student: RosterStudent) => {
    if (!student.recordId) return;
    setBusyUser(student.userId);
    setFeedback(null);
    const res = await recordCheckOutAction(student.recordId);
    setBusyUser(null);
    if (res.success) {
      setFeedback({
        type: "success",
        text: `${student.fullName} checked out (${res.data?.durationMinutes ?? 0} min).`,
      });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Check-out failed." });
    }
  };

  const handleCloseSession = async () => {
    if (
      !window.confirm(
        "Close this attendance session? All remaining unmarked active students in this section will be automatically marked Absent."
      )
    ) {
      return;
    }
    setClosing(true);
    setFeedback(null);
    const res = await closeAttendanceSessionAction(attendanceSessionId);
    setClosing(false);
    if (res.success) {
      setFeedback({
        type: "success",
        text: `Session closed. ${res.data?.autoMarkedAbsent ?? 0} unmarked student(s) marked Absent.`,
      });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Could not close session." });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {feedback ? (
          <p
            role={feedback.type === "error" ? "alert" : "status"}
            className={
              feedback.type === "error"
                ? "text-xs font-medium text-rose-600 dark:text-rose-400"
                : "text-xs font-medium text-zinc-700 dark:text-zinc-300"
            }
          >
            {feedback.text}
          </p>
        ) : (
          <p className="text-xs text-zinc-500">
            Provide a reason in the input box when correcting an existing attendance status.
          </p>
        )}

        {sessionStatus === "open" && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={closing}
            onClick={handleCloseSession}
          >
            {closing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Lock className="size-4" />
            )}
            Close Session &amp; Auto-Mark Absent
          </Button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
            <tr>
              <th className="py-2.5 pr-3 font-medium">Roll</th>
              <th className="py-2.5 pr-3 font-medium">Student</th>
              <th className="py-2.5 pr-3 font-medium">Status</th>
              <th className="py-2.5 pr-3 font-medium">In / Out</th>
              <th className="py-2.5 pr-3 font-medium">Reason (for corrections)</th>
              <th className="py-2.5 text-right font-medium">Quick Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {roster.map((s) => {
              const isBusy = busyUser === s.userId;
              return (
                <tr key={s.userId}>
                  <td className="py-3 pr-3 font-mono text-xs">{s.rollNumber}</td>
                  <td className="py-3 pr-3">
                    <p className="font-medium">{s.fullName}</p>
                    <p className="text-xs text-zinc-500">
                      {s.studentCode}
                      {s.alternativeAttendanceOnly ? " • Manual Only" : ""}
                    </p>
                  </td>
                  <td className="py-3 pr-3">
                    {s.status ? (
                      <Badge variant="outline" className="capitalize">
                        {s.status}
                      </Badge>
                    ) : (
                      <span className="text-xs text-zinc-400">Unmarked</span>
                    )}
                  </td>
                  <td className="py-3 pr-3 text-xs text-zinc-600 dark:text-zinc-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3" />
                      {s.checkInDisplay} / {s.checkOutDisplay}
                    </span>
                    {s.durationMinutes !== null && (
                      <p className="text-[11px] text-zinc-400">{s.durationMinutes} min</p>
                    )}
                  </td>
                  <td className="py-3 pr-3">
                    <Input
                      value={correctionReasons[s.userId] ?? ""}
                      onChange={(e) =>
                        setCorrectionReasons((prev) => ({
                          ...prev,
                          [s.userId]: e.target.value,
                        }))
                      }
                      placeholder={s.status ? "Mandatory for correction" : "Optional note"}
                      className="h-8 text-xs"
                    />
                  </td>
                  <td className="py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-1">
                      {(["present", "late", "absent", "excused"] as const).map((st) => (
                        <Button
                          key={st}
                          type="button"
                          size="sm"
                          variant={s.status === st ? "default" : "outline"}
                          disabled={isBusy || (sessionStatus === "closed" && !s.status)}
                          onClick={() => handleMark(s, st)}
                          className="h-7 px-2 text-xs uppercase"
                        >
                          {st[0]}
                        </Button>
                      ))}
                      {s.recordId &&
                        (s.status === "present" || s.status === "late") &&
                        s.checkOutDisplay === "—" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={isBusy}
                            onClick={() => handleCheckOut(s)}
                            className="h-7 px-2 text-xs"
                            title="Record Check-Out"
                          >
                            <LogOut className="size-3" />
                            Out
                          </Button>
                        )}
                      {s.status && s.checkOutDisplay !== "—" && (
                        <CheckCircle2 className="size-4 text-zinc-400" />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
