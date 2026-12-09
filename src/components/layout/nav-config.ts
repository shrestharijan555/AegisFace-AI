import type { UserRole } from "@/config/roles";

export interface PortalNavItem {
  title: string;
  href: string;
  icon:
    | "LayoutDashboard"
    | "Users"
    | "UserCheck"
    | "BookOpen"
    | "CalendarRange"
    | "CalendarCheck"
    | "ScanFace"
    | "ShieldCheck"
    | "FileCheck2"
    | "BarChart3"
    | "Bell"
    | "Settings"
    | "UserCircle";
}

export const ROLE_NAV_ITEMS: Record<UserRole, readonly PortalNavItem[]> = {
  admin: [
    { title: "Dashboard", href: "/dashboard/admin", icon: "LayoutDashboard" },
    { title: "Students", href: "/students", icon: "Users" },
    { title: "Teachers", href: "/teachers", icon: "UserCheck" },
    { title: "Classes & Sections", href: "/academics/classes", icon: "BookOpen" },
    { title: "Academic Sessions", href: "/academics/sessions", icon: "CalendarRange" },
    { title: "Attendance", href: "/attendance", icon: "CalendarCheck" },
    { title: "Live Recognition", href: "/attendance/live", icon: "ScanFace" },
    { title: "Biometrics", href: "/biometrics", icon: "ShieldCheck" },
    { title: "Attendance Requests", href: "/requests", icon: "FileCheck2" },
    { title: "Reports", href: "/reports", icon: "BarChart3" },
    { title: "Notifications", href: "/notifications", icon: "Bell" },
    { title: "Settings", href: "/settings", icon: "Settings" },
    { title: "Profile", href: "/profile", icon: "UserCircle" },
  ],
  teacher: [
    { title: "Dashboard", href: "/dashboard/teacher", icon: "LayoutDashboard" },
    { title: "My Classes", href: "/academics/classes", icon: "BookOpen" },
    { title: "My Students", href: "/students", icon: "Users" },
    { title: "Attendance", href: "/attendance", icon: "CalendarCheck" },
    { title: "Live Recognition", href: "/attendance/live", icon: "ScanFace" },
    { title: "Biometrics", href: "/biometrics", icon: "ShieldCheck" },
    { title: "Attendance Requests", href: "/requests", icon: "FileCheck2" },
    { title: "Reports", href: "/reports", icon: "BarChart3" },
    { title: "Notifications", href: "/notifications", icon: "Bell" },
    { title: "Profile", href: "/profile", icon: "UserCircle" },
  ],
  student: [
    { title: "Dashboard", href: "/dashboard/student", icon: "LayoutDashboard" },
    { title: "My Attendance", href: "/attendance", icon: "CalendarCheck" },
    { title: "Request Attendance", href: "/requests", icon: "FileCheck2" },
    { title: "Biometrics & Privacy", href: "/biometrics", icon: "ShieldCheck" },
    { title: "Reports", href: "/reports", icon: "BarChart3" },
    { title: "Notifications", href: "/notifications", icon: "Bell" },
    { title: "Profile", href: "/profile", icon: "UserCircle" },
  ],
};
