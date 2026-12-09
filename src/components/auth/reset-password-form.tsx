"use client";

import * as React from "react";
import { useActionState } from "react";
import { Eye, EyeOff, Loader2, Lock } from "lucide-react";
import { resetPasswordAction, type AuthActionState } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function ResetPasswordForm() {
  const [state, formAction, isPending] = useActionState<AuthActionState | null, FormData>(
    resetPasswordAction,
    null
  );
  const [showPassword, setShowPassword] = React.useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Set New Password</CardTitle>
        <CardDescription>
          Choose a strong password (at least 8 characters with uppercase, lowercase, and a
          number)
        </CardDescription>
      </CardHeader>
      <CardContent>
        {state?.error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
          >
            {state.error}
          </div>
        )}

        <form action={formAction} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="password" className="text-sm font-medium">
              New Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-2.5 left-3 size-4 text-zinc-400" />
              <Input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                className="pr-10 pl-9"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {state?.fieldErrors?.password?.[0] && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {state.fieldErrors.password[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="confirmPassword" className="text-sm font-medium">
              Confirm Password
            </label>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              required
            />
            {state?.fieldErrors?.confirmPassword?.[0] && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {state.fieldErrors.confirmPassword[0]}
              </p>
            )}
          </div>

          <Button type="submit" className="w-full" disabled={isPending}>
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Updating password...
              </>
            ) : (
              "Update Password"
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
