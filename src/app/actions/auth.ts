"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
} from "@/lib/auth/validation";
import { getAppUser, getRoleDashboardPath } from "@/lib/auth/session";
import { logAudit } from "@/lib/audit/logger";
import { env } from "@/config/env";

export interface AuthActionState {
  error?: string;
  success?: string;
  fieldErrors?: Record<string, string[]>;
}

export async function loginAction(
  _prevState: AuthActionState | null,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email")?.toString() ?? "",
    password: formData.get("password")?.toString() ?? "",
  });

  if (!parsed.success) {
    return {
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const { email, password } = parsed.data;
  const supabase = await createClient();

  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: email.toLowerCase(),
    password,
  });

  if (authError || !authData.user) {
    return {
      error: "Invalid email or password. Please verify your credentials and try again.",
    };
  }

  let destination = "/dashboard";

  try {
    let appUser = await db.query.users.findFirst({
      where: eq(users.supabaseAuthId, authData.user.id),
    });

    if (!appUser && authData.user.email_confirmed_at) {
      const byEmail = await db.query.users.findFirst({
        where: eq(users.email, email.toLowerCase()),
      });
      if (byEmail && !byEmail.supabaseAuthId) {
        const [linked] = await db
          .update(users)
          .set({
            supabaseAuthId: authData.user.id,
            updatedAt: new Date(),
          })
          .where(eq(users.id, byEmail.id))
          .returning();
        appUser = linked ?? byEmail;
      }
    }

    if (!appUser) {
      await supabase.auth.signOut();
      return {
        error:
          "Your account profile is not configured in AegisFace AI. Please contact the school administrator.",
      };
    }

    if (appUser.status !== "active") {
      await supabase.auth.signOut();
      const statusMessage =
        appUser.status === "pending_approval"
          ? "Your account is pending administrator approval."
          : "Your account is currently inactive or suspended. Please contact the administrator.";
      return { error: statusMessage };
    }

    await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, appUser.id));

    await logAudit(db, {
      actorUserId: appUser.id,
      actorRole: appUser.role,
      action: "AUTH_LOGIN_SUCCESS",
      entityType: "user",
      entityId: appUser.id,
    });

    destination = getRoleDashboardPath(appUser.role);
  } catch (error) {
    console.error("Login profile resolution failed:", error);
    await supabase.auth.signOut();
    return {
      error: "Unable to complete sign-in right now. Please try again shortly.",
    };
  }

  redirect(destination);
}

export async function logoutAction(): Promise<void> {
  const session = await getAppUser();
  const supabase = await createClient();

  if (session) {
    await logAudit(db, {
      actorUserId: session.appUser.id,
      actorRole: session.appUser.role,
      action: "AUTH_LOGOUT",
      entityType: "user",
      entityId: session.appUser.id,
    });
  }

  await supabase.auth.signOut();
  redirect("/login");
}

/**
 * Password recovery request.
 * Deliberately returns an identical non-enumerating success message whether or not
 * the email exists in the system.
 */
export async function forgotPasswordAction(
  _prevState: AuthActionState | null,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = forgotPasswordSchema.safeParse({
    email: formData.get("email")?.toString() ?? "",
  });

  if (!parsed.success) {
    return {
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const genericMessage =
    "If an active account exists for that email address, a password reset link has been sent.";

  try {
    const supabase = await createClient();
    const redirectTo = `${env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/auth/callback?next=/reset-password`;
    await supabase.auth.resetPasswordForEmail(parsed.data.email.toLowerCase(), {
      redirectTo,
    });
  } catch (error) {
    console.error("Password reset email dispatch error:", error);
  }

  return { success: genericMessage };
}

export async function resetPasswordAction(
  _prevState: AuthActionState | null,
  formData: FormData
): Promise<AuthActionState> {
  const parsed = resetPasswordSchema.safeParse({
    password: formData.get("password")?.toString() ?? "",
    confirmPassword: formData.get("confirmPassword")?.toString() ?? "",
  });

  if (!parsed.success) {
    return {
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      error:
        "Your password recovery session has expired. Please request a new reset link.",
    };
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });

  if (error) {
    return {
      error: "Unable to update password. Please ensure it meets security requirements.",
    };
  }

  const appUser = await db.query.users.findFirst({
    where: eq(users.supabaseAuthId, user.id),
  });

  if (appUser) {
    await logAudit(db, {
      actorUserId: appUser.id,
      actorRole: appUser.role,
      action: "AUTH_PASSWORD_RESET",
      entityType: "user",
      entityId: appUser.id,
    });
  }

  await supabase.auth.signOut();
  redirect("/login?reset=success");
}
