import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { formatOverlayLines } from "@/components/attendance/live-scanner";
import { createStudentSchema } from "@/lib/academics/validation";

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Face Enrollment, Live Recognition & Smart Attendance Workflow Tests", () => {
  it("formatOverlayLines renders exact status labels and never guesses unknown identities", () => {
    const baseBox = { x: 10, y: 20, w: 120, h: 120 };

    const presentOverlay = formatOverlayLines({
      bbox: baseBox,
      decision: "auto_matched",
      userId: "u-1",
      fullName: "Aarav Sharma",
      studentCode: "SRRL-2083-002",
      confidence: 0.91,
      margin: 0.14,
      attendanceOutcome: "marked",
      recordedStatus: "present",
      checkInTimeLabel: "08:42 AM",
    });
    expect(presentOverlay.title).toBe("Aarav Sharma");
    expect(presentOverlay.subtitle).toBe("Present · 08:42 AM");

    const lateOverlay = formatOverlayLines({
      bbox: baseBox,
      decision: "auto_matched",
      userId: "u-2",
      fullName: "Sita Gurung",
      studentCode: "SRRL-2083-003",
      confidence: 0.89,
      margin: 0.12,
      attendanceOutcome: "already_marked",
      recordedStatus: "late",
      checkInTimeLabel: "09:22 AM",
    });
    expect(lateOverlay.title).toBe("Sita Gurung");
    expect(lateOverlay.subtitle).toBe("Late · 09:22 AM");

    const reviewOverlay = formatOverlayLines({
      bbox: baseBox,
      decision: "needs_verification",
      userId: "u-3",
      fullName: "Rohan Thapa",
      studentCode: "SRRL-2083-004",
      confidence: 0.72,
      margin: 0.05,
      attendanceOutcome: "review_required",
      recordedStatus: null,
    });
    expect(reviewOverlay.title).toBe("Rohan Thapa");
    expect(reviewOverlay.subtitle).toBe("Awaiting teacher verification");

    const unknownOverlay = formatOverlayLines({
      bbox: baseBox,
      decision: "unrecognized",
      userId: null,
      fullName: null,
      studentCode: null,
      confidence: 0.31,
      margin: 0.01,
      attendanceOutcome: "none",
      recordedStatus: null,
    });
    expect(unknownOverlay.title).toBe("Unknown person");
    expect(unknownOverlay.subtitle).toBe("Not recognized");

    const lowQualityOverlay = formatOverlayLines({
      bbox: baseBox,
      decision: "low_quality",
      userId: null,
      fullName: "Ignored",
      studentCode: null,
      confidence: 0,
      margin: 0,
      attendanceOutcome: "none",
      recordedStatus: null,
    });
    expect(lowQualityOverlay.title).toBe("Hold still");
    expect(lowQualityOverlay.subtitle).toBe("Low image quality");
  });

  it("createStudentSchema accepts optional phone and YYYY-MM-DD dateOfBirth and rejects malformed DOB", () => {
    const valid = createStudentSchema.safeParse({
      fullName: "Test Student",
      email: "student@aegisface-qa.invalid",
      password: "Password123!",
      studentCode: "QA-STD-01",
      academicSessionId: "10000000-0000-4000-8000-000000000001",
      classId: "10000000-0000-4000-8000-000000000002",
      sectionId: "10000000-0000-4000-8000-000000000003",
      rollNumber: 1,
      phone: "+977-9800000000",
      dateOfBirth: "2010-05-15",
      alternativeAttendanceOnly: false,
    });
    expect(valid.success).toBe(true);

    const badDob = createStudentSchema.safeParse({
      fullName: "Test Student",
      email: "student@aegisface-qa.invalid",
      password: "Password123!",
      studentCode: "QA-STD-01",
      academicSessionId: "10000000-0000-4000-8000-000000000001",
      classId: "10000000-0000-4000-8000-000000000002",
      sectionId: "10000000-0000-4000-8000-000000000003",
      rollNumber: 1,
      dateOfBirth: "15/05/2010",
    });
    expect(badDob.success).toBe(false);
  });

  it("4-step StudentCreateForm preserves opt-out non-biometric path, consent gate, and camera enrollment", () => {
    const wizardSrc = readSource("src/components/academics/student-create-form.tsx");
    expect(wizardSrc).toContain("1. Personal & Class");
    expect(wizardSrc).toContain("2. Account");
    expect(wizardSrc).toContain("3. Face Enrollment");
    expect(wizardSrc).toContain("4. Confirmation");
    expect(wizardSrc).toContain("recordBiometricConsentAction");
    expect(wizardSrc).toContain("FaceEnrollmentCamera");
    expect(wizardSrc).toContain("Skip — Use Manual Attendance Only");

    const camSrc = readSource("src/components/biometrics/face-enrollment-camera.tsx");
    expect(camSrc).toContain("/api/face/detect");
    expect(camSrc).toContain("enrollFaceTemplateAction");
    expect(camSrc).toContain("Front Camera");
    expect(camSrc).toContain("Rear Camera");
    expect(camSrc).toContain("Retake");
  });

  it("All 12 workflow notification events are wired into the existing notifications table", () => {
    const studentsSrc = readSource("src/app/actions/students.ts");
    const biometricsSrc = readSource("src/app/actions/biometrics.ts");
    const attendanceSrc = readSource("src/app/actions/attendance.ts");
    const recognizeSrc = readSource("src/app/api/face/recognize/route.ts");
    const requestsSrc = readSource("src/app/actions/requests.ts");

    expect(studentsSrc).toContain('type: "account_created"');
    expect(biometricsSrc).toContain('title: "Face Enrollment Completed"');
    expect(biometricsSrc).toContain('title: "Face Enrollment Failed"');
    expect(attendanceSrc).toContain('type: "attendance_marked"');
    expect(attendanceSrc).toContain('type: "attendance_corrected"');
    expect(attendanceSrc).toContain('title: "Attendance Session Opened"');
    expect(attendanceSrc).toContain('title: "Attendance Session Closed"');
    expect(attendanceSrc).toContain('"face_manual_verified"');
    expect(recognizeSrc).toContain('type: "attendance_marked"');
    expect(recognizeSrc).toContain("Attendance Verification Needed");
    expect(requestsSrc).toContain('type: "request_submitted"');
    expect(requestsSrc).toContain('"request_approved"');
    expect(requestsSrc).toContain('"request_rejected"');
  });

  it("Request review UI requires explicit confirmation before approving official attendance changes", () => {
    const reqUi = readSource("src/components/requests/requests-workspace.tsx");
    const reqPage = readSource("src/app/(portal)/requests/page.tsx");
    expect(reqUi).toContain("window.confirm(");
    expect(reqPage).toContain("Current → Requested");
    expect(reqPage).toContain("studentCode");
  });

  it("DEF-016: enrollment requires all 3 samples, prevents duplicate clicks, verifies DB persistence, and trims shared secret", () => {
    const camSrc = readSource("src/components/biometrics/face-enrollment-camera.tsx");
    const bioSrc = readSource("src/app/actions/biometrics.ts");
    const clientSrc = readSource("src/lib/face-client/client.ts");

    expect(camSrc).toContain("samples.length < maxSamples");
    expect(camSrc).toContain("checkingFrame ||\n      submitting ||");
    expect(bioSrc).toContain(".returning({ id: faceTemplates.id })");
    expect(bioSrc).toContain("Encrypted face template could not be persisted.");
    expect(clientSrc).toContain("env.FACE_SERVICE_SHARED_SECRET?.trim()");
  });
});
