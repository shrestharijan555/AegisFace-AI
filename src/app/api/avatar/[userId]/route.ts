import { NextResponse, type NextRequest } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { studentEnrollments, students, users } from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getAppUser, getTeacherAssignedSectionIds } from "@/lib/auth/session";
import {
  canAccessUserAvatar,
  detectImageMimeFromBytes,
  extractAvatarStoragePath,
} from "@/lib/profile/image-validation";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Protected server-side avatar delivery route.
 * Streams private avatar objects from Supabase Storage only after server-side
 * RBAC and teacher section-scope verification.
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  const session = await getAppUser();
  if (!session) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { userId } = await context.params;
  if (!/^[0-9a-fA-F-]{36}$/.test(userId)) {
    return NextResponse.json({ error: "Invalid user identifier." }, { status: 400 });
  }

  let targetStudentInAssignedSection = false;
  if (
    session.appUser.role === USER_ROLES.TEACHER &&
    session.appUser.id !== userId
  ) {
    const assignedSections = await getTeacherAssignedSectionIds(session.appUser.id);
    if (assignedSections.length > 0) {
      const [match] = await db
        .select({ id: studentEnrollments.id })
        .from(studentEnrollments)
        .innerJoin(students, eq(studentEnrollments.studentId, students.id))
        .where(
          and(
            eq(students.userId, userId),
            eq(studentEnrollments.status, "active"),
            inArray(studentEnrollments.sectionId, assignedSections)
          )
        )
        .limit(1);
      targetStudentInAssignedSection = Boolean(match);
    }
  }

  const allowed = canAccessUserAvatar({
    requesterUserId: session.appUser.id,
    requesterRole: session.appUser.role,
    targetUserId: userId,
    targetStudentInAssignedSection,
  });

  if (!allowed) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const targetUser = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { avatarUrl: true },
  });

  const storagePath = extractAvatarStoragePath(targetUser?.avatarUrl);
  if (!storagePath) {
    return NextResponse.json({ error: "Avatar not found." }, { status: 404 });
  }

  const adminSupabase = createAdminClient();
  if (!adminSupabase) {
    return NextResponse.json(
      { error: "Avatar storage service is unavailable." },
      { status: 503 }
    );
  }

  const { data, error } = await adminSupabase.storage
    .from("avatars")
    .download(storagePath);

  if (error || !data) {
    return NextResponse.json({ error: "Avatar not found." }, { status: 404 });
  }

  const bytes = new Uint8Array(await data.arrayBuffer());
  const detected = detectImageMimeFromBytes(bytes);
  if (!detected) {
    return NextResponse.json({ error: "Invalid image resource." }, { status: 415 });
  }

  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": detected.mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
