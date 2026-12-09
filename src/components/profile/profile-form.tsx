"use client";

import * as React from "react";
import { Loader2, Save, Upload } from "lucide-react";
import { updateProfileAction, uploadAvatarAction } from "@/app/actions/profile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface ProfileFormProps {
  initialData: {
    fullName: string;
    email: string;
    role: string;
    phone: string;
    bio: string;
    address: string;
    emergencyContactName: string;
    emergencyContactPhone: string;
  };
}

export function ProfileForm({ initialData }: ProfileFormProps) {
  const [isPending, setIsPending] = React.useState(false);
  const [isUploading, setIsUploading] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsPending(true);
    setFeedback(null);
    const res = await updateProfileAction(new FormData(event.currentTarget));
    setIsPending(false);
    if (res.success) {
      setFeedback({ type: "success", text: res.data?.message ?? "Profile updated." });
    } else {
      setFeedback({ type: "error", text: res.error ?? "Failed to update profile." });
    }
  };

  const handleAvatarChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    setFeedback(null);
    const fd = new FormData();
    fd.append("avatar", file);
    const res = await uploadAvatarAction(fd);
    setIsUploading(false);
    if (res.success) {
      setFeedback({ type: "success", text: "Profile photo updated." });
    } else {
      setFeedback({ type: "error", text: res.error ?? "Failed to upload photo." });
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "error"
              ? "rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
              : "rounded-lg border border-zinc-300 bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          }
        >
          {feedback.text}
        </div>
      )}

      <div className="flex items-center gap-4">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800">
          {isUploading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Upload className="size-3.5" />
          )}
          Upload Profile Photo (JPEG/PNG/WebP, max 2 MB)
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleAvatarChange}
            className="hidden"
          />
        </label>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="fullName" className="text-xs font-medium">
              Full Name
            </label>
            <Input
              id="fullName"
              name="fullName"
              defaultValue={initialData.fullName}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="email" className="text-xs font-medium">
              Email Address (Managed by Administrator)
            </label>
            <Input id="email" value={initialData.email} disabled />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="role" className="text-xs font-medium">
              Account Role (Read-only)
            </label>
            <Input id="role" value={initialData.role} className="capitalize" disabled />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="phone" className="text-xs font-medium">
              Phone Number
            </label>
            <Input id="phone" name="phone" defaultValue={initialData.phone} />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="bio" className="text-xs font-medium">
            Bio
          </label>
          <textarea
            id="bio"
            name="bio"
            rows={3}
            defaultValue={initialData.bio}
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor="address" className="text-xs font-medium">
              Address
            </label>
            <Input id="address" name="address" defaultValue={initialData.address} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="emergencyContactName" className="text-xs font-medium">
              Emergency Contact Name
            </label>
            <Input
              id="emergencyContactName"
              name="emergencyContactName"
              defaultValue={initialData.emergencyContactName}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="emergencyContactPhone" className="text-xs font-medium">
              Emergency Contact Phone
            </label>
            <Input
              id="emergencyContactPhone"
              name="emergencyContactPhone"
              defaultValue={initialData.emergencyContactPhone}
            />
          </div>
        </div>

        <Button type="submit" size="sm" disabled={isPending}>
          {isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          Save Profile
        </Button>
      </form>
    </div>
  );
}
