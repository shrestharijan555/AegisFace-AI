"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { userProfiles, users } from "@/db/schema";
import { getAppUser } from "@/lib/auth/session";
import { updateProfileSchema } from "@/lib/auth/validation";
import {
  AVATAR_STORAGE_PREFIX,
  MAX_AVATAR_BYTES,
  buildAvatarStoragePath,
  detectImageMimeFromBytes,
  extractAvatarStoragePath,
} from "@/lib/profile/image-validation";
import { createClient } from "@/lib/supabase/server";
import { logAudit } from "@/lib/audit/logger";
import type { ActionResult } from "@/types";

/**
 * Updates only user-editable personal profile fields.
 * Role, status, email, and administrative flags are strictly ignored.
 */
export async function updateProfileAction(
  formData: FormData
): Promise<ActionResult<{ message: string }>> {
  const session = await getAppUser();
  if (!session) {
    return { success: false, error: "Authentication required." };
  }

  const parsed = updateProfileSchema.safeParse({
    fullName: formData.get("fullName")?.toString() ?? "",
    phone: formData.get("phone")?.toString() ?? "",
    bio: formData.get("bio")?.toString() ?? "",
    address: formData.get("address")?.toString() ?? "",
    emergencyContactName: formData.get("emergencyContactName")?.toString() ?? "",
    emergencyContactPhone: formData.get("emergencyContactPhone")?.toString() ?? "",
    themePreference: formData.get("themePreference")?.toString() || undefined,
  });

  if (!parsed.success) {
    const firstError = Object.values(parsed.error.flatten().fieldErrors)[0]?.[0];
    return { success: false, error: firstError ?? "Invalid profile data." };
  }

  const {
    fullName,
    phone,
    bio,
    address,
    emergencyContactName,
    emergencyContactPhone,
    themePreference,
  } = parsed.data;

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          fullName,
          ...(themePreference ? { themePreference } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, session.appUser.id));

      await tx
        .insert(userProfiles)
        .values({
          userId: session.appUser.id,
          phone: phone || null,
          bio: bio || null,
          address: address || null,
          emergencyContactName: emergencyContactName || null,
          emergencyContactPhone: emergencyContactPhone || null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: userProfiles.userId,
          set: {
            phone: phone || null,
            bio: bio || null,
            address: address || null,
            emergencyContactName: emergencyContactName || null,
            emergencyContactPhone: emergencyContactPhone || null,
            updatedAt: new Date(),
          },
        });

      await logAudit(tx, {
        actorUserId: session.appUser.id,
        actorRole: session.appUser.role,
        action: "PROFILE_UPDATED",
        entityType: "user_profile",
        entityId: session.appUser.id,
      });
    });

    revalidatePath("/profile");
    revalidatePath("/dashboard");
    return { success: true, data: { message: "Profile updated successfully." } };
  } catch (error) {
    console.error("Failed to update profile:", error);
    return { success: false, error: "Could not save profile changes." };
  }
}

/**
 * Uploads a validated profile image into the private `avatars` bucket under
 * the authenticated user's Supabase Auth UUID (`auth.uid()`), stores only the
 * private object reference, and removes the replaced avatar object.
 */
export async function uploadAvatarAction(
  formData: FormData
): Promise<ActionResult<{ avatarUrl: string }>> {
  const session = await getAppUser();
  if (!session) {
    return { success: false, error: "Authentication required." };
  }

  const file = formData.get("avatar");
  if (!(file instanceof File) || file.size === 0) {
    return { success: false, error: "Please select an image file." };
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return { success: false, error: "Profile image must be 2 MB or smaller." };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImageMimeFromBytes(bytes);

  if (!detected) {
    return {
      success: false,
      error: "Invalid image file. Only genuine JPEG, PNG, and WebP images are permitted.",
    };
  }

  // Reject spoofed MIME headers that contradict actual file bytes
  if (file.type && file.type !== detected.mime) {
    return {
      success: false,
      error: "Image MIME type does not match file contents.",
    };
  }

  const storagePath = buildAvatarStoragePath(session.authUser.id, detected.ext);
  const previousStoragePath = extractAvatarStoragePath(session.appUser.avatarUrl);

  try {
    const supabase = await createClient();
    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(storagePath, bytes, {
        contentType: detected.mime,
        upsert: false,
      });

    if (uploadError) {
      return {
        success: false,
        error: "Unable to upload avatar to private storage. Please check storage policies.",
      };
    }

    const storedRef = `${AVATAR_STORAGE_PREFIX}${storagePath}`;

    try {
      await db
        .update(users)
        .set({ avatarUrl: storedRef, updatedAt: new Date() })
        .where(eq(users.id, session.appUser.id));
    } catch (dbErr) {
      // Remove newly uploaded object if DB update fails to avoid orphans
      await supabase.storage.from("avatars").remove([storagePath]);
      throw dbErr;
    }

    // Best-effort cleanup of the previous avatar file owned by this user
    if (
      previousStoragePath &&
      previousStoragePath !== storagePath &&
      previousStoragePath.startsWith(`${session.authUser.id}/`)
    ) {
      try {
        await supabase.storage.from("avatars").remove([previousStoragePath]);
      } catch (cleanupErr) {
        console.error("Previous avatar cleanup failed:", cleanupErr);
      }
    }

    await logAudit(db, {
      actorUserId: session.appUser.id,
      actorRole: session.appUser.role,
      action: "PROFILE_AVATAR_UPDATED",
      entityType: "user",
      entityId: session.appUser.id,
    });

    revalidatePath("/profile");
    return {
      success: true,
      data: { avatarUrl: `/api/avatar/${session.appUser.id}` },
    };
  } catch (error) {
    console.error("Avatar upload failed:", error);
    return { success: false, error: "Unexpected error uploading avatar." };
  }
}
