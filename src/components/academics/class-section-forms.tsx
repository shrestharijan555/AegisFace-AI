"use client";

import * as React from "react";
import { Loader2, Plus } from "lucide-react";
import { createClassAction, createSectionAction } from "@/app/actions/academics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface OptionItem {
  id: string;
  label: string;
}

export function CreateClassForm({ sessions }: { sessions: OptionItem[] }) {
  const [isPending, setIsPending] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const formRef = React.useRef<HTMLFormElement>(null);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsPending(true);
    setMessage(null);
    const res = await createClassAction(new FormData(event.currentTarget));
    setIsPending(false);
    if (res.success) {
      formRef.current?.reset();
      setMessage("Class created successfully.");
    } else {
      setMessage(res.error ?? "Failed to create class.");
    }
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3">
      {message && <p className="text-xs text-zinc-600 dark:text-zinc-300">{message}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <select
          name="academicSessionId"
          required
          className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
        >
          <option value="">Select Session</option>
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <Input name="name" placeholder="Class name (e.g. Grade 10)" required />
        <Input
          name="numericLevel"
          type="number"
          defaultValue="1"
          placeholder="Level (-2 to 12)"
          required
        />
      </div>
      <Button type="submit" size="sm" disabled={isPending}>
        {isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Add Class
      </Button>
    </form>
  );
}

export function CreateSectionForm({
  classes,
  teachers,
}: {
  classes: OptionItem[];
  teachers: OptionItem[];
}) {
  const [isPending, setIsPending] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const formRef = React.useRef<HTMLFormElement>(null);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsPending(true);
    setMessage(null);
    const res = await createSectionAction(new FormData(event.currentTarget));
    setIsPending(false);
    if (res.success) {
      formRef.current?.reset();
      setMessage("Section created successfully.");
    } else {
      setMessage(res.error ?? "Failed to create section.");
    }
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-3">
      {message && <p className="text-xs text-zinc-600 dark:text-zinc-300">{message}</p>}
      <div className="grid gap-3 sm:grid-cols-4">
        <select
          name="classId"
          required
          className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
        >
          <option value="">Select Class</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <Input name="name" placeholder="Section (A–Z or custom)" required />
        <Input name="roomNumber" placeholder="Room (optional)" />
        <select
          name="classTeacherId"
          className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
        >
          <option value="">Class Teacher (Optional)</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" size="sm" disabled={isPending}>
        {isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Add Section
      </Button>
    </form>
  );
}
