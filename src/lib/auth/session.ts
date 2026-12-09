import { cache } from "react";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import type { User as SupabaseAuthUser } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { db } from "@/db";
import { sections, teacherAssignments, teachers, users } from "@/db/schema";
import {
  USER_ROLES,
  hasPermission,
  type Permission,
  type UserRole,
} from "@/config/roles";
import type { AppUser } from "@/types";

export interface AppUserSession {
  authUser: SupabaseAuthUser;
  appUser: AppUser;
}

export class AuthorizationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = "AuthorizationError";
    this.statusCode = statusCode;
  }
}

/**
 * Returns the canonical dashboard path for each role.
 */
export function getRoleDashboardPath(role: UserRole): string {
  switch (role) {
    case USER_ROLES.ADMIN:
      return "/dashboard/admin";
    case USER_ROLES.TEACHER:
      return "/dashboard/teacher";
    case USER_ROLES.STUDENT:
      return "/dashboard/student";
  }
}

/**
 * Retrieves the current Supabase Auth user, memoized per request via React.cache().
 */
export const getAuthUser = cache(async (): Promise<SupabaseAuthUser | null> => {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return null;
    }

    return user;
  } catch {
    return null;
  }
});

/**
 * Resolves the authenticated Supabase user to the PostgreSQL application user.
 * Enforces strict account status check: non-active accounts are rejected.
 */
export const getAppUser = cache(async (): Promise<AppUserSession | null> => {
  const authUser = await getAuthUser();
  if (!authUser) {
    return null;
  }

  try {
    const row = await db.query.users.findFirst({
      where: eq(users.supabaseAuthId, authUser.id),
    });

    if (!row || row.status !== "active") {
      return null;
    }

    return {
      authUser,
      appUser: {
        id: row.id,
        supabaseAuthId: row.supabaseAuthId,
        email: row.email,
        fullName: row.fullName,
        role: row.role,
        status: row.status,
        avatarUrl: row.avatarUrl,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
    };
  } catch {
    return null;
  }
});

/**
 * Enforces an authenticated active session on Server Components & layouts.
 */
export async function requireAuthUser(redirectTo = "/login"): Promise<AppUserSession> {
  const session = await getAppUser();
  if (!session) {
    redirect(redirectTo);
  }
  return session;
}

/**
 * Enforces an allowed role on Server Components & layouts.
 * Redirects unauthorized authenticated users to their own dashboard.
 */
export async function requireRole(
  allowedRoles: readonly UserRole[]
): Promise<AppUserSession> {
  const session = await requireAuthUser();
  if (!allowedRoles.includes(session.appUser.role)) {
    redirect(getRoleDashboardPath(session.appUser.role));
  }
  return session;
}

/**
 * Server Action / API guard that throws AuthorizationError instead of redirecting.
 */
export async function assertRole(
  allowedRoles: readonly UserRole[]
): Promise<AppUserSession> {
  const session = await getAppUser();
  if (!session) {
    throw new AuthorizationError("Authentication required.", 401);
  }
  if (!allowedRoles.includes(session.appUser.role)) {
    throw new AuthorizationError(
      "You do not have permission to perform this action.",
      403
    );
  }
  return session;
}

/**
 * Server Action / API guard enforcing a specific RBAC permission.
 */
export async function assertPermission(permission: Permission): Promise<AppUserSession> {
  const session = await getAppUser();
  if (!session) {
    throw new AuthorizationError("Authentication required.", 401);
  }
  if (!hasPermission(session.appUser.role, permission)) {
    throw new AuthorizationError("Insufficient permissions for this operation.", 403);
  }
  return session;
}

/**
 * Returns the active section IDs a teacher is authorized to access.
 * Unassigned teachers receive an empty array (zero-access default).
 */
export async function getTeacherAssignedSectionIds(userId: string): Promise<string[]> {
  const teacherRow = await db.query.teachers.findFirst({
    where: and(eq(teachers.userId, userId), eq(teachers.isActive, true)),
  });

  if (!teacherRow) {
    return [];
  }

  const [assignedRows, classTeacherSections] = await Promise.all([
    db
      .select({ sectionId: teacherAssignments.sectionId })
      .from(teacherAssignments)
      .innerJoin(sections, eq(sections.id, teacherAssignments.sectionId))
      .where(
        and(
          eq(teacherAssignments.teacherId, teacherRow.id),
          eq(teacherAssignments.isActive, true),
          eq(sections.isActive, true)
        )
      ),
    db
      .select({ sectionId: sections.id })
      .from(sections)
      .where(
        and(eq(sections.classTeacherId, teacherRow.id), eq(sections.isActive, true))
      ),
  ]);

  const sectionSet = new Set<string>();
  for (const r of assignedRows) sectionSet.add(r.sectionId);
  for (const r of classTeacherSections) sectionSet.add(r.sectionId);
  return Array.from(sectionSet);
}

/**
 * Pure scope evaluator (also unit-testable without DB): verifies whether
 * a user has access to a given section.
 */
export function isSectionAccessible(params: {
  role: UserRole;
  targetSectionId: string;
  assignedSectionIds: readonly string[];
}): boolean {
  if (params.role === USER_ROLES.ADMIN) {
    return true;
  }
  if (params.role === USER_ROLES.TEACHER) {
    return params.assignedSectionIds.includes(params.targetSectionId);
  }
  return false;
}

/**
 * Server-side guard enforcing class/section scope for Admin and Teacher operations.
 */
export async function assertSectionAccess(
  session: AppUserSession,
  sectionId: string
): Promise<void> {
  if (session.appUser.role === USER_ROLES.ADMIN) {
    return;
  }
  if (session.appUser.role === USER_ROLES.TEACHER) {
    const assignedIds = await getTeacherAssignedSectionIds(session.appUser.id);
    if (isSectionAccessible({
      role: session.appUser.role,
      targetSectionId: sectionId,
      assignedSectionIds: assignedIds,
    })) {
      return;
    }
  }
  throw new AuthorizationError(
    "You are not authorized to access records for this class section.",
    403
  );
}
