import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import { attendanceRecords, classes, sections, users } from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getAppUser, getTeacherAssignedSectionIds } from "@/lib/auth/session";
import { formatSchoolTime, getSchoolDateISO, sanitizeCsvCell } from "@/lib/utils";
import { checkRateLimit } from "@/lib/security/rate-limit";

const CSV_HEADER = [
  "Date",
  "AttendanceCode",
  "FullName",
  "SubjectType",
  "Class",
  "Section",
  "Status",
  "CheckIn_NPT",
  "CheckOut_NPT",
  "Method",
  "Remarks",
].join(",");

const ALLOWED_STATUSES = new Set(["present", "late", "absent", "excused"]);

function buildCsvResponse(csvBody: string): NextResponse {
  // Prefix UTF-8 BOM for clean Nepali/Unicode rendering in spreadsheet apps
  return new NextResponse(`\uFEFF${csvBody}`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="aegisface-attendance-${getSchoolDateISO()}.csv"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

/**
 * RBAC-protected, formula-injection-safe CSV attendance report export.
 */
export async function GET(request: NextRequest) {
  const session = await getAppUser();
  if (!session) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rl = checkRateLimit(`export:csv:${session.appUser.id}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many export requests. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSeconds) } }
    );
  }

  const { searchParams } = request.nextUrl;
  const fromDate = searchParams.get("from")?.trim() || "";
  const toDate = searchParams.get("to")?.trim() || "";
  const statusFilter = searchParams.get("status")?.trim() || "";

  const conditions = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    conditions.push(gte(attendanceRecords.attendanceDate, fromDate));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    conditions.push(lte(attendanceRecords.attendanceDate, toDate));
  }
  if (ALLOWED_STATUSES.has(statusFilter)) {
    conditions.push(
      eq(
        attendanceRecords.status,
        statusFilter as "present" | "late" | "absent" | "excused"
      )
    );
  }

  if (session.appUser.role === USER_ROLES.STUDENT) {
    conditions.push(eq(attendanceRecords.subjectUserId, session.appUser.id));
  } else if (session.appUser.role === USER_ROLES.TEACHER) {
    const assignedIds = await getTeacherAssignedSectionIds(session.appUser.id);
    if (assignedIds.length === 0) {
      return buildCsvResponse(`${CSV_HEADER}\n`);
    }
    conditions.push(eq(attendanceRecords.subjectType, "student"));
    conditions.push(inArray(attendanceRecords.sectionId, assignedIds));
  }

  const rows = await db
    .select({
      date: attendanceRecords.attendanceDate,
      code: attendanceRecords.attendanceCode,
      fullName: users.fullName,
      subjectType: attendanceRecords.subjectType,
      className: classes.name,
      sectionName: sections.name,
      status: attendanceRecords.status,
      checkInTime: attendanceRecords.checkInTime,
      checkOutTime: attendanceRecords.checkOutTime,
      method: attendanceRecords.verificationMethod,
      remarks: attendanceRecords.remarks,
    })
    .from(attendanceRecords)
    .innerJoin(users, eq(attendanceRecords.subjectUserId, users.id))
    .leftJoin(classes, eq(attendanceRecords.classId, classes.id))
    .leftJoin(sections, eq(attendanceRecords.sectionId, sections.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(attendanceRecords.attendanceDate))
    .limit(5000);

  const lines = rows.map((r) =>
    [
      sanitizeCsvCell(r.date),
      sanitizeCsvCell(r.code),
      sanitizeCsvCell(r.fullName),
      sanitizeCsvCell(r.subjectType),
      sanitizeCsvCell(r.className ?? ""),
      sanitizeCsvCell(r.sectionName ?? ""),
      sanitizeCsvCell(r.status),
      sanitizeCsvCell(formatSchoolTime(r.checkInTime)),
      sanitizeCsvCell(formatSchoolTime(r.checkOutTime)),
      sanitizeCsvCell(r.method),
      sanitizeCsvCell(r.remarks ?? ""),
    ].join(",")
  );

  const csv = [CSV_HEADER, ...lines].join("\n") + "\n";
  return buildCsvResponse(csv);
}
