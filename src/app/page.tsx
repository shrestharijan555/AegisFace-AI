import Link from "next/link";
import {
  CalendarCheck,
  FileCheck2,
  Lock,
  ScanFace,
  ShieldCheck,
  Users,
} from "lucide-react";
import { siteConfig } from "@/config/site";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ThemeToggle } from "@/components/ui/theme-toggle";

const capabilities = [
  {
    icon: ScanFace,
    title: "Facial Recognition Attendance",
    description:
      "Authorized single-face and multi-face webcam scanning with quality checks, uncertain-match review, and atomic check-in/check-out.",
  },
  {
    icon: FileCheck2,
    title: "Dual-Mode Attendance Requests",
    description:
      "Students and teachers can submit attendance and correction requests with optional evidence and full approval audit trails.",
  },
  {
    icon: ShieldCheck,
    title: "Privacy-First Biometrics",
    description:
      "Explicit informed and guardian consent, zero raw frame persistence, encrypted templates at rest, and penalty-free manual opt-out.",
  },
  {
    icon: Users,
    title: "Strict Role & Section Scoping",
    description:
      "Dedicated workspaces for Administrators, Teachers (scoped strictly to assigned sections), and Students.",
  },
  {
    icon: CalendarCheck,
    title: "Flexible Academic Structure",
    description:
      "Supports Nursery through Grade 12, custom classes, Sections A–Z, configurable schedules, and historical promotion records.",
  },
  {
    icon: Lock,
    title: "Immutable Audit & Reports",
    description:
      "School-wide and section-scoped analytics with formula-safe CSV and PDF exports protected by server-side RBAC.",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-white/80 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/80">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">
              <ScanFace className="size-5" />
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight">{siteConfig.name}</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {siteConfig.institution}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Badge variant="outline" className="hidden sm:inline-flex">
              {siteConfig.defaultTimezone}
            </Badge>
            <Link href="/login">
              <Button size="sm">Sign In</Button>
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
        <section className="mx-auto max-w-3xl text-center">
          <Badge variant="secondary" className="mb-4">
            {siteConfig.institution}
          </Badge>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900 sm:text-5xl dark:text-zinc-50">
            Smart Facial Recognition &amp; Attendance Management
          </h1>
          <p className="mt-4 text-base text-zinc-600 sm:text-lg dark:text-zinc-400">
            A privacy-first school attendance platform combining authorized webcam
            recognition with structured attendance requests, role-scoped workflows, and
            verifiable audit history.
          </p>
        </section>

        <section className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {capabilities.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.title} className="flex flex-col">
                <CardHeader>
                  <div className="mb-3 flex size-10 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100">
                    <Icon className="size-5" />
                  </div>
                  <CardTitle className="text-base">{item.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <CardDescription className="leading-relaxed">
                    {item.description}
                  </CardDescription>
                </CardContent>
              </Card>
            );
          })}
        </section>
      </main>

      <footer className="border-t border-zinc-200 py-8 dark:border-zinc-800">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 text-xs text-zinc-500 sm:flex-row sm:px-6 dark:text-zinc-400">
          <p>
            {siteConfig.name} &mdash; {siteConfig.institution}
          </p>
          <p>Biometric privacy protected &middot; Dual-mode attendance</p>
        </div>
      </footer>
    </div>
  );
}
