"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarRange,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  ScanFace,
  Settings,
  ShieldCheck,
  UserCheck,
  UserCircle,
  Users,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/utils";
import { logoutAction } from "@/app/actions/auth";
import { ROLE_NAV_ITEMS, type PortalNavItem } from "./nav-config";
import type { AppUser } from "@/types";

const ICONS: Record<PortalNavItem["icon"], React.ComponentType<{ className?: string }>> = {
  LayoutDashboard,
  Users,
  UserCheck,
  BookOpen,
  CalendarRange,
  CalendarCheck,
  ScanFace,
  ShieldCheck,
  FileCheck2,
  BarChart3,
  Bell,
  Settings,
  UserCircle,
};

interface AppSidebarProps {
  user: AppUser;
  onNavigate?: () => void;
  showCloseButton?: boolean;
  onClose?: () => void;
}

export function AppSidebar({
  user,
  onNavigate,
  showCloseButton,
  onClose,
}: AppSidebarProps) {
  const pathname = usePathname();
  const navItems = ROLE_NAV_ITEMS[user.role];

  return (
    <aside className="flex h-full w-64 flex-col border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex h-16 items-center justify-between border-b border-zinc-200 px-4 dark:border-zinc-800">
        <Link
          href={`/dashboard/${user.role}`}
          onClick={onNavigate}
          className="flex items-center gap-2.5"
        >
          <div className="flex size-8 items-center justify-center rounded-lg bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900">
            <ScanFace className="size-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              {siteConfig.name}
            </p>
            <p className="truncate text-[11px] text-zinc-500 capitalize dark:text-zinc-400">
              {user.role} Portal
            </p>
          </div>
        </Link>

        {showCloseButton && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-1 overflow-y-auto p-3">
        {navItems.map((item) => {
          const Icon = ICONS[item.icon];
          const isActive =
            pathname === item.href ||
            (item.href !== `/dashboard/${user.role}` &&
              pathname.startsWith(`${item.href}/`));

          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                isActive
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
              )}
            >
              <Icon className="size-4 shrink-0" />
              <span className="truncate">{item.title}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-zinc-200 p-3 dark:border-zinc-800">
        <div className="mb-2 flex items-center gap-2.5 rounded-lg bg-zinc-50 px-2.5 py-2 dark:bg-zinc-900">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
            {user.fullName
              .split(" ")
              .slice(0, 2)
              .map((p) => p[0])
              .join("")
              .toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
              {user.fullName}
            </p>
            <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              {user.email}
            </p>
          </div>
        </div>

        <form action={logoutAction}>
          <button
            type="submit"
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
          >
            <LogOut className="size-3.5" />
            Sign Out
          </button>
        </form>
      </div>
    </aside>
  );
}
