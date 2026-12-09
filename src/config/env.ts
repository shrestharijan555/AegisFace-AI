import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  APP_TIMEZONE: z.string().min(1).default("Asia/Kathmandu"),
  FACE_SERVICE_URL: z.string().url().optional(),
  FACE_SERVICE_SHARED_SECRET: z.string().min(16).optional(),
  BIOMETRIC_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(1095),
  ENABLE_AUTO_FACE_ATTENDANCE: z.enum(["true", "false"]).default("false"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = envSchema.safeParse({
    DATABASE_URL: source.DATABASE_URL || undefined,
    NEXT_PUBLIC_SUPABASE_URL: source.NEXT_PUBLIC_SUPABASE_URL || undefined,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: source.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
    SUPABASE_SERVICE_ROLE_KEY: source.SUPABASE_SERVICE_ROLE_KEY || undefined,
    NEXT_PUBLIC_APP_URL: source.NEXT_PUBLIC_APP_URL || undefined,
    APP_TIMEZONE: source.APP_TIMEZONE || undefined,
    FACE_SERVICE_URL: source.FACE_SERVICE_URL || undefined,
    FACE_SERVICE_SHARED_SECRET: source.FACE_SERVICE_SHARED_SECRET || undefined,
    BIOMETRIC_RETENTION_DAYS: source.BIOMETRIC_RETENTION_DAYS || undefined,
    ENABLE_AUTO_FACE_ATTENDANCE: source.ENABLE_AUTO_FACE_ATTENDANCE || undefined,
    NODE_ENV: source.NODE_ENV || undefined,
  });

  if (!parsed.success) {
    if (source.NODE_ENV === "production") {
      throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
    }
    return {
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      APP_TIMEZONE: "Asia/Kathmandu",
      BIOMETRIC_RETENTION_DAYS: 1095,
      ENABLE_AUTO_FACE_ATTENDANCE: "false",
      NODE_ENV: (source.NODE_ENV as "development" | "test" | "production") || "development",
    };
  }

  return parsed.data;
}

export const env = parseEnv();
