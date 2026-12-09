"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Send, X } from "lucide-react";
import {
  reviewAttendanceRequestAction,
  submitAttendanceRequestAction,
} from "@/app/actions/requests";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function SubmitRequestForm({ defaultDate }: { defaultDate: string }) {
  const router = useRouter();
  const formRef = React.useRef<HTMLFormElement>(null);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    const res = await submitAttendanceRequestAction(new FormData(e.currentTarget));
    setBusy(false);
    if (res.success) {
      formRef.current?.reset();
      setFeedback({
        type: "success",
        text: "Attendance request submitted and reviewers notified.",
      });
      router.refresh();
    } else {
      setFeedback({ type: "error", text: res.error ?? "Failed to submit request." });
    }
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4">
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
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="req-date" className="text-xs font-medium">
            Attendance Date
          </label>
          <Input
            id="req-date"
            name="attendanceDate"
            type="date"
            defaultValue={defaultDate}
            required
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="req-status" className="text-xs font-medium">
            Requested Status
          </label>
          <select
            id="req-status"
            name="requestedStatus"
            defaultValue="present"
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
          >
            <option value="present">Present</option>
            <option value="late">Late</option>
            <option value="excused">Excused</option>
          </select>
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="req-reason" className="text-xs font-medium">
          Reason (minimum 10 characters)
        </label>
        <textarea
          id="req-reason"
          name="reason"
          rows={3}
          required
          placeholder="Explain why you are requesting attendance or correction..."
          className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm dark:border-zinc-800 dark:bg-zinc-950"
        />
      </div>

      <Button type="submit" size="sm" disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        Submit Request
      </Button>
    </form>
  );
}

export function RequestReviewControls({
  requestId,
  subjectName,
  attendanceDate,
  requestedStatus,
}: {
  requestId: string;
  subjectName?: string;
  attendanceDate?: string;
  requestedStatus?: string;
}) {
  const router = useRouter();
  const [comment, setComment] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleDecision = async (decision: "approved" | "rejected") => {
    if (decision === "approved") {
      const confirmed = window.confirm(
        `Approve attendance request for ${subjectName ?? "this user"} (${attendanceDate ?? "selected date"}) and set official attendance status to "${requestedStatus ?? "requested"}"?`
      );
      if (!confirmed) return;
    }

    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.set("requestId", requestId);
    fd.set("decision", decision);
    fd.set("reviewerComments", comment.trim() || `${decision} by reviewer`);
    const res = await reviewAttendanceRequestAction(fd);
    setBusy(false);
    if (res.success) {
      router.refresh();
    } else {
      setError(res.error ?? "Review failed.");
    }
  };

  return (
    <div className="space-y-1.5">
      {error && <p className="text-[11px] text-rose-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Reviewer comment"
          className="h-7 w-40 text-xs"
        />
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={() => handleDecision("approved")}
          className="h-7 px-2 text-xs"
        >
          <Check className="size-3" />
          Approve
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => handleDecision("rejected")}
          className="h-7 px-2 text-xs"
        >
          <X className="size-3" />
          Reject
        </Button>
      </div>
    </div>
  );
}
