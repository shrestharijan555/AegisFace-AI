"use client";

import * as React from "react";
import Link from "next/link";
import { useActionState } from "react";
import { Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { loginAction, type AuthActionState } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface LoginFormProps {
  resetSuccess?: boolean;
  callbackError?: string | null;
}

export function LoginForm({ resetSuccess, callbackError }: LoginFormProps) {
  const [state, formAction, isPending] = useActionState<AuthActionState | null, FormData>(
    loginAction,
    null
  );
  const [showPassword, setShowPassword] = React.useState(false);

  return (
    <Card className="border-zinc-200 dark:border-zinc-800">
      <CardHeader className="space-y-1">
        <CardTitle className="text-xl">Sign In</CardTitle>
        <CardDescription>
          Enter your school email and password to access AegisFace AI
        </CardDescription>
      </CardHeader>
      <CardContent>
        {resetSuccess && (
          <div
            role="status"
            className="mb-4 rounded-lg border border-zinc-300 bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          >
            Your password has been updated. Please sign in with your new password.
          </div>
        )}

        {(state?.error || callbackError) && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
          >
            {state?.error ??
              "Authentication link expired or invalid. Please sign in again."}
          </div>
        )}

        <form action={formAction} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="email"
              className="text-sm font-medium text-zinc-900 dark:text-zinc-100"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-2.5 left-3 size-4 text-zinc-400" />
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="name@school.edu.np"
                className="pl-9"
                required
              />
            </div>
            {state?.fieldErrors?.email?.[0] && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {state.fieldErrors.email[0]}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="password"
                className="text-sm font-medium text-zinc-900 dark:text-zinc-100"
              >
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs text-zinc-600 underline-offset-4 hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-2.5 left-3 size-4 text-zinc-400" />
              <Input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                className="pr-10 pl-9"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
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

          <Button type="submit" className="w-full" disabled={isPending}>
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Signing in...
              </>
            ) : (
              "Sign In"
            )}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
