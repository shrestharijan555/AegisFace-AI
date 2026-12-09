"use client";

import * as React from "react";
import { Loader2, Save } from "lucide-react";
import { updateDefaultCutoffSettingAction } from "@/app/actions/attendance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CutoffSettingForm({ currentCutoff }: { currentCutoff: string }) {
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const res = await updateDefaultCutoffSettingAction(new FormData(e.currentTarget));
    setBusy(false);
    if (res.success) {
      setMessage(`Default late cutoff updated to ${res.data?.cutoff} NPT.`);
    } else {
      setMessage(res.error ?? "Failed to update cutoff.");
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {message && (
        <p role="status" className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
          {message}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Input
          name="defaultLateCutoff"
          type="time"
          defaultValue={currentCutoff}
          required
          className="w-36"
        />
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save Cutoff
        </Button>
      </div>
    </form>
  );
}
