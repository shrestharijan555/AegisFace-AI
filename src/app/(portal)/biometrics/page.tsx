import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  biometricConsents,
  faceTemplates,
  studentEnrollments,
  students,
  users,
} from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { getTeacherAssignedSectionIds, requireAuthUser } from "@/lib/auth/session";
import { PageHeader } from "@/components/layout/page-header";
import {
  ConsentManagerForm,
  StaffEnrollmentWorkspace,
} from "@/components/biometrics/biometrics-workspace";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function BiometricsPage() {
  const { appUser } = await requireAuthUser();

  const [ownConsent, ownTemplate] = await Promise.all([
    db
      .select({ status: biometricConsents.status, recordedAt: biometricConsents.recordedAt })
      .from(biometricConsents)
      .where(eq(biometricConsents.userId, appUser.id))
      .orderBy(desc(biometricConsents.recordedAt))
      .limit(1),
    db
      .select({
        id: faceTemplates.id,
        algorithmVersion: faceTemplates.algorithmVersion,
        retentionExpiresAt: faceTemplates.retentionExpiresAt,
      })
      .from(faceTemplates)
      .where(eq(faceTemplates.userId, appUser.id))
      .limit(1),
  ]);

  const currentOwnStatus = ownConsent[0]?.status ?? "not_recorded";

  if (appUser.role === USER_ROLES.STUDENT) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Biometric Consent & Privacy"
          description="Facial recognition is strictly opt-in. Manual attendance is always available without penalty."
          breadcrumbs={[
            { label: "Dashboard", href: "/dashboard/student" },
            { label: "Biometrics & Privacy" },
          ]}
        />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your Biometric Status</CardTitle>
            <CardDescription>
              Raw webcam frames are never stored; only encrypted mathematical vectors are
              retained when you opt in.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-wrap gap-3">
              <Badge variant="outline" className="capitalize">
                Consent: {currentOwnStatus.replace("_", " ")}
              </Badge>
              <Badge variant={ownTemplate[0] ? "secondary" : "outline"}>
                Template: {ownTemplate[0] ? "Enrolled (Encrypted)" : "Not Enrolled"}
              </Badge>
            </div>

            <ConsentManagerForm
              targetUserId={appUser.id}
              currentStatus={currentOwnStatus}
              showGuardianFields
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  // Staff view (Admin school-wide; Teacher scoped to assigned sections)
  const isAdmin = appUser.role === USER_ROLES.ADMIN;
  const assignedSectionIds = isAdmin
    ? null
    : await getTeacherAssignedSectionIds(appUser.id);

  const studentRows =
    isAdmin || (assignedSectionIds && assignedSectionIds.length > 0)
      ? await db
          .select({
            userId: users.id,
            fullName: users.fullName,
            code: students.studentCode,
            alternativeAttendanceOnly: students.alternativeAttendanceOnly,
          })
          .from(studentEnrollments)
          .innerJoin(students, eq(studentEnrollments.studentId, students.id))
          .innerJoin(users, eq(students.userId, users.id))
          .where(
            and(
              eq(studentEnrollments.status, "active"),
              eq(students.isActive, true),
              !isAdmin && assignedSectionIds
                ? inArray(studentEnrollments.sectionId, assignedSectionIds)
                : undefined
            )
          )
          .limit(100)
      : [];

  const userIds = studentRows.map((s) => s.userId);
  const [consents, templates] =
    userIds.length > 0
      ? await Promise.all([
          db
            .select({
              userId: biometricConsents.userId,
              status: biometricConsents.status,
              recordedAt: biometricConsents.recordedAt,
            })
            .from(biometricConsents)
            .where(inArray(biometricConsents.userId, userIds))
            .orderBy(desc(biometricConsents.recordedAt)),
          db
            .select({ userId: faceTemplates.userId })
            .from(faceTemplates)
            .where(inArray(faceTemplates.userId, userIds)),
        ])
      : [[], []];

  const latestConsentMap = new Map<string, "granted" | "withdrawn" | "declined">();
  for (const c of consents) {
    if (!latestConsentMap.has(c.userId)) {
      latestConsentMap.set(c.userId, c.status);
    }
  }
  const templateSet = new Set(templates.map((t) => t.userId));

  const subjects = studentRows.map((s) => ({
    userId: s.userId,
    fullName: s.fullName,
    code: s.code,
    consentStatus: latestConsentMap.get(s.userId) ?? ("not_recorded" as const),
    hasTemplate: templateSet.has(s.userId),
    alternativeAttendanceOnly: s.alternativeAttendanceOnly,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Biometric Consent & Face Enrollment"
        description="Manage informed consent and capture encrypted facial templates for authorized students"
        breadcrumbs={[
          { label: "Dashboard", href: `/dashboard/${appUser.role}` },
          { label: "Biometrics" },
        ]}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Face Enrollment Workspace</CardTitle>
          <CardDescription>
            Only students with active recorded biometric consent are eligible for
            enrollment
          </CardDescription>
        </CardHeader>
        <CardContent>
          <StaffEnrollmentWorkspace subjects={subjects} />
        </CardContent>
      </Card>
    </div>
  );
}
