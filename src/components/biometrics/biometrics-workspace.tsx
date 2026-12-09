"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck, Trash2 } from "lucide-react";
import {
  deleteFaceTemplateAction,
  recordBiometricConsentAction,
} from "@/app/actions/biometrics";
import { FaceEnrollmentCamera } from "@/components/biometrics/face-enrollment-camera";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface SubjectSummary {
  userId: string;
  fullName: string;
  code: string;
  consentStatus: "granted" | "withdrawn" | "declined" | "not_recorded";
  hasTemplate: boolean;
  alternativeAttendanceOnly: boolean;
}

export function ConsentManagerForm({
  targetUserId,
  currentStatus,
  showGuardianFields = true,
}: {
  targetUserId: string;
  currentStatus: string;
  showGuardianFields?: boolean;
}) {
  const router = useRouter();
  const [status, setStatus] = React.useState<"granted" | "withdrawn" | "declined">(
    currentStatus === "granted" ? "granted" : "declined"
  );
  const [isPending, setIsPending] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsPending(true);
    setFeedback(null);
    const fd = new FormData(e.currentTarget);
    fd.set("targetUserId", targetUserId);
    fd.set("status", status);
    const res = await recordBiometricConsentAction(fd);
    setIsPending(false);
    if (res.success) {
      setFeedback(
        res.data?.templatePurged
          ? "Consent updated and stored biometric template permanently deleted."
          : "Biometric consent preference saved."
      );
      router.refresh();
    } else {
      setFeedback(res.error ?? "Failed to save consent.");
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {feedback && (
        <p role="status" className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {feedback}
        </p>
      )}

      <div className="flex flex-wrap gap-3 text-sm">
        {(["granted", "declined", "withdrawn"] as const).map((opt) => (
          <label
            key={opt}
            className="flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800"
          >
            <input
              type="radio"
              name="consentChoice"
              checked={status === opt}
              onChange={() => setStatus(opt)}
            />
            <span className="capitalize">
              {opt === "granted"
                ? "Grant Biometric Consent"
                : opt === "declined"
                ? "Decline (Manual Attendance Only)"
                : "Withdraw Consent & Delete Template"}
            </span>
          </label>
        ))}
      </div>

      {showGuardianFields && status === "granted" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Input name="guardianName" placeholder="Guardian Full Name" />
          <Input name="guardianRelationship" placeholder="Relationship (e.g. Parent)" />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" name="guardianConsentVerified" required />
            Guardian informed consent verified
          </label>
        </div>
      )}

      <Input name="consentNotes" placeholder="Optional notes" />

      <Button type="submit" size="sm" disabled={isPending}>
        {isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <ShieldCheck className="size-4" />
        )}
        Save Consent Preference
      </Button>
    </form>
  );
}

export function StaffEnrollmentWorkspace({
  subjects,
}: {
  subjects: SubjectSummary[];
}) {
  const router = useRouter();
  const [selectedUserId, setSelectedUserId] = React.useState(
    subjects.find((s) => s.consentStatus === "granted")?.userId ?? ""
  );
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const selectedSubject = subjects.find((s) => s.userId === selectedUserId);

  const handleDelete = async (userId: string) => {
    if (!window.confirm("Permanently delete this user's encrypted biometric template?")) {
      return;
    }
    setBusy(true);
    const res = await deleteFaceTemplateAction(userId);
    setBusy(false);
    if (res.success) {
      setMessage("Biometric template deleted.");
      router.refresh();
    } else {
      setMessage(res.error ?? "Failed to delete template.");
    }
  };

  return (
    <div className="space-y-6">
      {message && (
        <p role="status" className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {message}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <select
            value={selectedUserId}
            onChange={(e) => {
              setSelectedUserId(e.target.value);
              setMessage(null);
            }}
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
          >
            <option value="">Select consenting student to enroll</option>
            {subjects
              .filter((s) => s.consentStatus === "granted")
              .map((s) => (
                <option key={s.userId} value={s.userId}>
                  {s.fullName} ({s.code}) {s.hasTemplate ? "• Enrolled" : ""}
                </option>
              ))}
          </select>

          {selectedUserId ? (
            <FaceEnrollmentCamera
              key={selectedUserId}
              targetUserId={selectedUserId}
              studentName={selectedSubject?.fullName}
              onSuccess={(res) => {
                setMessage(
                  `Encrypted face template saved (${res.samplesCount} samples, ${Math.round(res.qualityScore * 100)}% quality).`
                );
                router.refresh();
              }}
              onError={(err) => setMessage(err)}
            />
          ) : (
            <p className="rounded-lg border border-dashed border-zinc-300 p-4 text-xs text-zinc-500 dark:border-zinc-800">
              Select a student with granted biometric consent above to start camera enrollment.
            </p>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800">
              <tr>
                <th className="py-2 pr-3 font-medium">Student</th>
                <th className="py-2 pr-3 font-medium">Consent</th>
                <th className="py-2 pr-3 font-medium">Template</th>
                <th className="py-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {subjects.map((s) => (
                <tr key={s.userId}>
                  <td className="py-2.5 pr-3">
                    <p className="font-medium">{s.fullName}</p>
                    <p className="text-xs text-zinc-500">{s.code}</p>
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge variant="outline" className="capitalize">
                      {s.consentStatus.replace("_", " ")}
                    </Badge>
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge variant={s.hasTemplate ? "secondary" : "outline"}>
                      {s.hasTemplate ? "Encrypted" : "None"}
                    </Badge>
                  </td>
                  <td className="py-2.5 text-right">
                    {s.hasTemplate && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => handleDelete(s.userId)}
                        title="Delete biometric template"
                      >
                        <Trash2 className="size-3.5 text-rose-600" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
