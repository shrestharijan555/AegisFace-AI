import { siteConfig } from "@/config/site";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 py-12 dark:bg-zinc-950">
      <div className="fixed top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold tracking-tight">{siteConfig.name}</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {siteConfig.institution}
          </p>
        </div>
        <ForgotPasswordForm />
      </div>
    </main>
  );
}
