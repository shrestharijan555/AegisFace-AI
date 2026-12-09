"use client";

import * as React from "react";
import { Link2, Loader2, UserPlus } from "lucide-react";
import {
  assignTeacherToSectionAction,
  createTeacherAction,
} from "@/app/actions/teachers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface OptionItem {
  id: string;
  label: string;
}

export function TeacherCreateForm() {
  const [isPending, setIsPending] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const formRef = React.useRef<HTMLFormElement>(null);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsPending(true);
    setFeedback(null);
    const res = await createTeacherAction(new FormData(event.currentTarget));
    setIsPending(false);
    if (res.success) {
      formRef.current?.reset();
      setFeedback({ type: "success", text: "Teacher account created successfully." });
    } else {
      setFeedback({ type: "error", text: res.error ?? "Failed to create teacher." });
    }
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4">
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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input name="fullName" placeholder="Full Name" required />
        <Input name="email" type="email" placeholder="teacher@school.edu.np" required />
        <Input name="password" type="password" placeholder="Initial Password (min 8)" required />
        <Input name="employeeCode" placeholder="Employee ID (e.g. EMP-001)" required />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Input name="department" placeholder="Department (e.g. Science)" />
        <Input name="designation" placeholder="Designation (e.g. Senior Teacher)" />
        <Input name="phone" placeholder="Phone Number" />
      </div>

      <Button type="submit" size="sm" disabled={isPending}>
        {isPending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <UserPlus className="size-4" />
        )}
        Create Teacher Account
      </Button>
    </form>
  );
}

export function TeacherAssignForm({
  teachers,
  sections,
}: {
  teachers: OptionItem[];
  sections: OptionItem[];
}) {
  const [isPending, setIsPending] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const formRef = React.useRef<HTMLFormElement>(null);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsPending(true);
    setMessage(null);
    const res = await assignTeacherToSectionAction(new FormData(event.currentTarget));
    setIsPending(false);
    if (res.success) {
      formRef.current?.reset();
      setMessage("Teacher assigned to section.");
    } else {
      setMessage(res.error ?? "Failed to assign teacher.");
    }
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3">
      {message && <p className="text-xs text-zinc-600 dark:text-zinc-300">{message}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <select
          name="teacherId"
          required
          className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
        >
          <option value="">Select Teacher</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>

        <select
          name="sectionId"
          required
          className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
        >
          <option value="">Select Section</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>

        <Input name="subjectName" placeholder="Subject (optional)" />
      </div>

      <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
        <input type="checkbox" name="isPrimaryClassTeacher" />
        Designate as primary class teacher for this section
      </label>

      <Button type="submit" size="sm" disabled={isPending}>
        {isPending ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
        Assign Section
      </Button>
    </form>
  );
}
