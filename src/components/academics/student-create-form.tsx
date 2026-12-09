"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  ScanFace,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { createStudentAction } from "@/app/actions/students";
import { recordBiometricConsentAction } from "@/app/actions/biometrics";
import {
  FaceEnrollmentCamera,
  type FaceEnrollmentResult,
} from "@/components/biometrics/face-enrollment-camera";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface SelectOption {
  id: string;
  label: string;
}

interface SectionOption extends SelectOption {
  classId: string;
}

type Step = 1 | 2 | 3 | 4;

interface FormState {
  fullName: string;
  studentCode: string;
  email: string;
  phone: string;
  dateOfBirth: string;
  academicSessionId: string;
  classId: string;
  sectionId: string;
  rollNumber: string;
  guardianName: string;
  guardianPhone: string;
  guardianRelationship: string;
  password: string;
  confirmPassword: string;
  alternativeAttendanceOnly: boolean;
}

const INITIAL_FORM: FormState = {
  fullName: "",
  studentCode: "",
  email: "",
  phone: "",
  dateOfBirth: "",
  academicSessionId: "",
  classId: "",
  sectionId: "",
  rollNumber: "",
  guardianName: "",
  guardianPhone: "",
  guardianRelationship: "",
  password: "",
  confirmPassword: "",
  alternativeAttendanceOnly: false,
};

const STEPS: Array<{ id: Step; label: string }> = [
  { id: 1, label: "1. Personal & Class" },
  { id: 2, label: "2. Account" },
  { id: 3, label: "3. Face Enrollment" },
  { id: 4, label: "4. Confirmation" },
];

export function StudentCreateForm({
  sessions,
  classes,
  sections,
}: {
  sessions: SelectOption[];
  classes: SelectOption[];
  sections: SectionOption[];
}) {
  const router = useRouter();
  const [step, setStep] = React.useState<Step>(1);
  const [form, setForm] = React.useState<FormState>({
    ...INITIAL_FORM,
    academicSessionId: sessions[0]?.id ?? "",
  });
  const [showPassword, setShowPassword] = React.useState(false);
  const [isPending, setIsPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Created student record for Step 3 & Step 4
  const [createdStudent, setCreatedStudent] = React.useState<{
    studentId: string;
    userId: string;
  } | null>(null);

  // Step 3 biometric consent & enrollment status
  const [guardianVerified, setGuardianVerified] = React.useState(false);
  const [consentRecorded, setConsentRecorded] = React.useState(false);
  const [consentSaving, setConsentSaving] = React.useState(false);
  const [enrollmentOutcome, setEnrollmentOutcome] = React.useState<
    | { state: "enrolled"; result: FaceEnrollmentResult }
    | { state: "manual_only" }
    | { state: "pending" }
  >({ state: "pending" });

  const filteredSections = form.classId
    ? sections.filter((s) => s.classId === form.classId)
    : sections;

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };

  const validateStep1 = (): boolean => {
    if (form.fullName.trim().length < 2) {
      setError("Please enter the student's full name.");
      return false;
    }
    if (form.studentCode.trim().length < 2) {
      setError("Please enter a unique Student ID.");
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      setError("Please enter a valid email address.");
      return false;
    }
    if (!form.academicSessionId || !form.classId || !form.sectionId) {
      setError("Please select an academic session, class, and section.");
      return false;
    }
    const roll = Number.parseInt(form.rollNumber, 10);
    if (!Number.isFinite(roll) || roll < 1) {
      setError("Please enter a valid positive roll number.");
      return false;
    }
    return true;
  };

  const handleProvisionAccount = async () => {
    setError(null);
    if (form.password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("Password and confirmation do not match.");
      return;
    }

    setIsPending(true);
    const fd = new FormData();
    fd.set("fullName", form.fullName.trim());
    fd.set("studentCode", form.studentCode.trim());
    fd.set("email", form.email.trim());
    fd.set("phone", form.phone.trim());
    fd.set("dateOfBirth", form.dateOfBirth.trim());
    fd.set("academicSessionId", form.academicSessionId);
    fd.set("classId", form.classId);
    fd.set("sectionId", form.sectionId);
    fd.set("rollNumber", form.rollNumber);
    fd.set("guardianName", form.guardianName.trim());
    fd.set("guardianPhone", form.guardianPhone.trim());
    fd.set("guardianRelationship", form.guardianRelationship.trim());
    fd.set("password", form.password);
    fd.set("alternativeAttendanceOnly", form.alternativeAttendanceOnly ? "true" : "false");

    const res = await createStudentAction(fd);
    setIsPending(false);

    if (!res.success || !res.data) {
      setError(res.error ?? "Failed to create student account.");
      return;
    }

    setCreatedStudent(res.data);
    router.refresh();

    if (form.alternativeAttendanceOnly) {
      setEnrollmentOutcome({ state: "manual_only" });
      setStep(4);
    } else {
      setStep(3);
    }
  };

  const handleRecordConsent = async (status: "granted" | "declined") => {
    if (!createdStudent) return;
    setError(null);

    if (status === "granted" && !guardianVerified) {
      setError("Please confirm informed guardian/student consent before opening the camera.");
      return;
    }

    setConsentSaving(true);
    const fd = new FormData();
    fd.set("targetUserId", createdStudent.userId);
    fd.set("status", status);
    fd.set("isMinor", "true");
    fd.set("guardianName", form.guardianName.trim());
    fd.set("guardianRelationship", form.guardianRelationship.trim() || "Parent/Guardian");
    fd.set("guardianConsentVerified", guardianVerified ? "true" : "false");
    fd.set(
      "consentNotes",
      status === "granted"
        ? "Recorded during guided student registration."
        : "Opted for non-biometric manual attendance during registration."
    );

    const res = await recordBiometricConsentAction(fd);
    setConsentSaving(false);

    if (!res.success) {
      setError(res.error ?? "Could not save consent preference.");
      return;
    }

    if (status === "granted") {
      setConsentRecorded(true);
    } else {
      setEnrollmentOutcome({ state: "manual_only" });
      setStep(4);
    }
  };

  const resetWizard = () => {
    setForm({ ...INITIAL_FORM, academicSessionId: sessions[0]?.id ?? "" });
    setCreatedStudent(null);
    setGuardianVerified(false);
    setConsentRecorded(false);
    setEnrollmentOutcome({ state: "pending" });
    setError(null);
    setStep(1);
  };

  const selectedClassName = classes.find((c) => c.id === form.classId)?.label ?? "";
  const selectedSectionName = sections.find((s) => s.id === form.sectionId)?.label ?? "";

  return (
    <div className="space-y-5">
      {/* 4-Step Progress Indicator */}
      <nav aria-label="Registration steps" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((s) => {
          const isCurrent = step === s.id;
          const isCompleted = step > s.id;
          return (
            <div
              key={s.id}
              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                isCurrent
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                  : isCompleted
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : "border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
              }`}
            >
              {s.label}
            </div>
          );
        })}
      </nav>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      {/* STEP 1: Personal & Academic Details */}
      {step === 1 && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              name="fullName"
              value={form.fullName}
              onChange={(e) => updateField("fullName", e.target.value)}
              placeholder="Student Full Name *"
              required
            />
            <Input
              name="studentCode"
              value={form.studentCode}
              onChange={(e) => updateField("studentCode", e.target.value)}
              placeholder="Student ID (e.g. SRRL-2083-002) *"
              required
            />
            <Input
              name="email"
              type="email"
              value={form.email}
              onChange={(e) => updateField("email", e.target.value)}
              placeholder="student@school.edu.np *"
              required
            />
            <Input
              name="phone"
              value={form.phone}
              onChange={(e) => updateField("phone", e.target.value)}
              placeholder="Phone (Optional)"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              name="dateOfBirth"
              type="date"
              value={form.dateOfBirth}
              onChange={(e) => updateField("dateOfBirth", e.target.value)}
              aria-label="Date of Birth (Optional)"
            />
            <select
              name="academicSessionId"
              value={form.academicSessionId}
              onChange={(e) => updateField("academicSessionId", e.target.value)}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
            >
              <option value="">Academic Session *</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            <select
              name="classId"
              value={form.classId}
              onChange={(e) => {
                updateField("classId", e.target.value);
                updateField("sectionId", "");
              }}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
            >
              <option value="">Class *</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              name="sectionId"
              value={form.sectionId}
              onChange={(e) => updateField("sectionId", e.target.value)}
              className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
            >
              <option value="">Section *</option>
              {filteredSections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.label}
                </option>
              ))}
            </select>

            <Input
              name="rollNumber"
              type="number"
              min={1}
              value={form.rollNumber}
              onChange={(e) => updateField("rollNumber", e.target.value)}
              placeholder="Roll Number *"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              name="guardianName"
              value={form.guardianName}
              onChange={(e) => updateField("guardianName", e.target.value)}
              placeholder="Guardian Name (Optional)"
            />
            <Input
              name="guardianPhone"
              value={form.guardianPhone}
              onChange={(e) => updateField("guardianPhone", e.target.value)}
              placeholder="Guardian Phone (Optional)"
            />
            <Input
              name="guardianRelationship"
              value={form.guardianRelationship}
              onChange={(e) => updateField("guardianRelationship", e.target.value)}
              placeholder="Relationship (e.g. Parent)"
            />
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (validateStep1()) setStep(2);
              }}
            >
              Continue to Account Setup
              <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* STEP 2: Account Credentials & Attendance Preference */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            Creating account for <strong className="text-zinc-900 dark:text-zinc-100">{form.fullName}</strong> ({form.studentCode}) —{" "}
            {selectedClassName} {selectedSectionName}, Roll #{form.rollNumber}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="relative">
              <Input
                name="password"
                type={showPassword ? "text" : "password"}
                value={form.password}
                onChange={(e) => updateField("password", e.target.value)}
                placeholder="Initial Password (min 8 characters) *"
                className="pr-10"
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute top-1.5 right-2 inline-flex size-6 items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            <Input
              name="confirmPassword"
              type={showPassword ? "text" : "password"}
              value={form.confirmPassword}
              onChange={(e) => updateField("confirmPassword", e.target.value)}
              placeholder="Confirm Initial Password *"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-zinc-200 p-3 text-xs text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={form.alternativeAttendanceOnly}
              onChange={(e) => updateField("alternativeAttendanceOnly", e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <strong>Use manual attendance only (opt out of face recognition).</strong>{" "}
              The student will be marked via teacher roll call without any biometric capture.
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isPending}
              onClick={() => setStep(1)}
            >
              <ArrowLeft className="size-4" />
              Back
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isPending}
              onClick={handleProvisionAccount}
            >
              {isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <UserPlus className="size-4" />
              )}
              {form.alternativeAttendanceOnly
                ? "Create Account (Manual Attendance)"
                : "Create Account & Continue to Face Enrollment"}
            </Button>
          </div>
        </div>
      )}

      {/* STEP 3: Biometric Consent & Guided Camera Enrollment */}
      {step === 3 && createdStudent && (
        <div className="space-y-4">
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">
              Account created for {form.fullName} ({form.studentCode}). Now handle optional face enrollment:
            </p>
            <p className="mt-1">
              Face recognition is strictly opt-in. Raw camera photos are never saved — only an
              encrypted numerical template is stored, and consent can be withdrawn at any time.
            </p>
          </div>

          {!consentRecorded ? (
            <div className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-zinc-800 dark:text-zinc-200">
                <input
                  type="checkbox"
                  checked={guardianVerified}
                  onChange={(e) => setGuardianVerified(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm that informed consent (including parent/guardian consent for minor
                  students) has been granted to enroll{" "}
                  <strong>{form.fullName}</strong> for classroom attendance recognition.
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={consentSaving}
                  onClick={() => void handleRecordConsent("granted")}
                >
                  {consentSaving ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="size-4" />
                  )}
                  Record Consent &amp; Open Camera
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={consentSaving}
                  onClick={() => void handleRecordConsent("declined")}
                >
                  Skip — Use Manual Attendance Only
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <FaceEnrollmentCamera
                targetUserId={createdStudent.userId}
                studentName={form.fullName}
                onSuccess={(result) => {
                  setEnrollmentOutcome({ state: "enrolled", result });
                  setStep(4);
                }}
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEnrollmentOutcome({ state: "pending" });
                    setStep(4);
                  }}
                >
                  Finish Without Capturing Now (Enroll Later)
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 4: Confirmation */}
      {step === 4 && createdStudent && (
        <div className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Student Registration Complete
              </p>
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                {form.fullName} ({form.studentCode}) is active in {selectedClassName}{" "}
                {selectedSectionName}, Roll #{form.rollNumber}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">Account: Active</Badge>
            <Badge variant="outline">
              {enrollmentOutcome.state === "enrolled"
                ? `Face Enrolled (${enrollmentOutcome.result.samplesCount} samples • ${Math.round(enrollmentOutcome.result.qualityScore * 100)}% quality)`
                : enrollmentOutcome.state === "manual_only"
                ? "Attendance Mode: Manual Only (Non-Biometric)"
                : "Face Enrollment: Deferred (Can Enroll on /biometrics)"}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button type="button" size="sm" onClick={resetWizard}>
              <UserPlus className="size-4" />
              Register Another Student
            </Button>
            <Link href="/attendance/live">
              <Button type="button" size="sm" variant="outline">
                <ScanFace className="size-4" />
                Open Live Attendance
              </Button>
            </Link>
            <Link href="/biometrics">
              <Button type="button" size="sm" variant="ghost">
                Biometrics &amp; Consent
              </Button>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
