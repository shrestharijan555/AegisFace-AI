import Link from "next/link";
import { ScanFace } from "lucide-react";
import { siteConfig } from "@/config/site";
import { LoginForm } from "@/components/auth/login-form";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string; error?: string }>;
}) {
  const params = await searchParams;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-12 dark:bg-zinc-950">
      <div className="fixed top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <Link
            href="/"
            className="flex size-12 items-center justify-center rounded-xl bg-zinc-900 text-white shadow-xs dark:bg-zinc-100 dark:text-zinc-900"
          >
            <ScanFace className="size-6" />
          </Link>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            {siteConfig.name}
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {siteConfig.institution}
          </p>
        </div>

        <LoginForm
          resetSuccess={params.reset === "success"}
          callbackError={params.error ?? null}
        />

        <p className="text-center text-xs text-zinc-500 dark:text-zinc-400">
          Accounts are provisioned by the school administrator.
        </p>
      </div>
    </main>
  );
}
