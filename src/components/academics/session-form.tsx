"use client";

import * as React from "react";
import { Loader2, Plus } from "lucide-react";
import { createAcademicSessionAction } from "@/app/actions/academics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AcademicSessionForm() {
  const [isPending, setIsPending] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const formRef = React.useRef<HTMLFormElement>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsPending(true);
    setFeedback(null);
    const formData = new FormData(event.currentTarget);
    const result = await createAcademicSessionAction(formData);
    setIsPending(false);

    if (result.success) {
      formRef.current?.reset();
      setFeedback({ type: "success", text: "Academic session created successfully." });
    } else {
      setFeedback({
        type: "error",
        text: result.error ?? "Failed to create academic session.",
      });
    }
  };

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "error"
              ? "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
              : "rounded-lg border border-zinc-300 bg-zinc-100 px-3 py-2 text-xs text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          }
        >
          {feedback.text}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="session-name" className="text-xs font-medium">
            Session Name
          </label>
          <Input
            id="session-name"
            name="name"
            placeholder="2083 BS (2026-2027)"
            required
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="session-start" className="text-xs font-medium">
            Start Date
          </label>
          <Input id="session-start" name="startDate" type="date" required />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="session-end" className="text-xs font-medium">
            End Date
          </label>
          <Input id="session-end" name="endDate" type="date" required />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-6 text-xs text-zinc-700 dark:text-zinc-300">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="isCurrent" defaultChecked />
          Set as current active academic session
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="provisionStandardClasses"
            value="true"
            defaultChecked
          />
          Auto-provision Nursery–Grade 12 with Sections A, B, C
        </label>
      </div>

      <Button type="submit" size="sm" disabled={isPending}>
        {isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Create Session
      </Button>
    </form>
  );
}
