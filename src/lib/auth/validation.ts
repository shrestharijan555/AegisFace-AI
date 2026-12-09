import { z } from "zod";
import { USER_ROLES } from "@/config/roles";

export const loginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
});

export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "Password must be at least 8 characters.")
      .max(128, "Password is too long.")
      .regex(/[A-Z]/, "Password must contain at least one uppercase letter.")
      .regex(/[a-z]/, "Password must contain at least one lowercase letter.")
      .regex(/[0-9]/, "Password must contain at least one number."),
    confirmPassword: z.string().min(1, "Please confirm your password."),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const updateProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(255, "Full name is too long."),
  phone: z
    .string()
    .trim()
    .max(50, "Phone number is too long.")
    .optional()
    .or(z.literal("")),
  bio: z.string().trim().max(500, "Bio must be 500 characters or fewer.").optional().or(z.literal("")),
  address: z.string().trim().max(500, "Address is too long.").optional().or(z.literal("")),
  emergencyContactName: z.string().trim().max(255).optional().or(z.literal("")),
  emergencyContactPhone: z.string().trim().max(50).optional().or(z.literal("")),
  themePreference: z.enum(["light", "dark", "system"]).optional(),
});

export const adminCreateUserSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(255),
  email: z.string().trim().email("Valid email is required.").max(255),
  password: z
    .string()
    .min(8, "Initial password must be at least 8 characters.")
    .max(128),
  role: z.enum([USER_ROLES.ADMIN, USER_ROLES.TEACHER, USER_ROLES.STUDENT]),
  phone: z.string().trim().max(50).optional().or(z.literal("")),
});

export function isSafeInternalRedirect(path: string | null | undefined): boolean {
  if (!path) return false;
  return path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\");
}
