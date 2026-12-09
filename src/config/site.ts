import type { UserRole } from "./roles";

export const siteConfig = {
  name: "AegisFace AI",
  shortName: "AegisFace",
  institution: "Shree Ratna Rajya Laxmi Secondary School",
  description:
    "Smart Facial Recognition and Dual-Mode Attendance Management System for Shree Ratna Rajya Laxmi Secondary School.",
  defaultTimezone: "Asia/Kathmandu",
  defaultLateCutoff: "09:15",
} as const;

export interface NavItem {
  title: string;
  href: string;
  icon: string;
  roles: readonly UserRole[];
}

export const MAIN_NAV_ITEMS: readonly NavItem[] = [
  {
    title: "Dashboard",
    href: "/dashboard",
    icon: "LayoutDashboard",
    roles: ["admin", "teacher", "student"],
  },
  {
    title: "Live Attendance",
    href: "/attendance/live",
    icon: "ScanFace",
    roles: ["admin", "teacher"],
  },
  {
    title: "Attendance Records",
    href: "/attendance",
    icon: "CalendarCheck",
    roles: ["admin", "teacher", "student"],
  },
  {
    title: "Attendance Requests",
    href: "/requests",
    icon: "FileCheck2",
    roles: ["admin", "teacher", "student"],
  },
  {
    title: "Biometric Enrollment",
    href: "/biometrics",
    icon: "ShieldCheck",
    roles: ["admin", "teacher", "student"],
  },
  {
    title: "Academics",
    href: "/academics",
    icon: "GraduationCap",
    roles: ["admin", "teacher"],
  },
  {
    title: "Users & Accounts",
    href: "/users",
    icon: "Users",
    roles: ["admin", "teacher"],
  },
  {
    title: "Reports",
    href: "/reports",
    icon: "BarChart3",
    roles: ["admin", "teacher"],
  },
  {
    title: "Audit Logs",
    href: "/audit-logs",
    icon: "ScrollText",
    roles: ["admin"],
  },
  {
    title: "Settings",
    href: "/settings",
    icon: "Settings",
    roles: ["admin", "teacher", "student"],
  },
];
