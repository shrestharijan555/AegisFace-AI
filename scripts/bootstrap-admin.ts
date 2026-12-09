import { config } from "dotenv";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { userProfiles, users } from "@/db/schema";
import { USER_ROLES } from "@/config/roles";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/audit/logger";

config({ path: ".env.local", quiet: true });

function parseAdminTarget(): { fullName: string; email: string } {
  const args = process.argv.slice(2);
  let fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() ?? "";
  let email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() ?? "";

  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === "--password" || flag?.startsWith("--password=")) {
      throw new Error(
        "Passing passwords via CLI arguments is prohibited. Use the interactive hidden prompt."
      );
    }
    if (flag === "--name" && args[i + 1]) {
      fullName = args[i + 1]!.trim();
      i += 1;
    } else if (flag === "--email" && args[i + 1]) {
      email = args[i + 1]!.trim();
      i += 1;
    } else {
      throw new Error(
        "Usage: npx tsx scripts/bootstrap-admin.ts --name \"<Full Name>\" --email \"<admin@domain>\" (or set BOOTSTRAP_ADMIN_NAME & BOOTSTRAP_ADMIN_EMAIL)"
      );
    }
  }

  if (fullName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(
      "Valid administrator name and email are required via --name / --email or BOOTSTRAP_ADMIN_NAME / BOOTSTRAP_ADMIN_EMAIL."
    );
  }

  return { fullName, email: email.toLowerCase() };
}

function validateStrongPassword(password: string): string[] {
  const errors: string[] = [];
  if (password.length < 12) {
    errors.push("Password must be at least 12 characters long.");
  }
  if (!/[A-Z]/.test(password)) {
    errors.push("Password must contain at least one uppercase letter.");
  }
  if (!/[a-z]/.test(password)) {
    errors.push("Password must contain at least one lowercase letter.");
  }
  if (!/[0-9]/.test(password)) {
    errors.push("Password must contain at least one number.");
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    errors.push("Password must contain at least one special character.");
  }
  return errors;
}

/**
 * Prompts for hidden password input on an interactive TTY without echoing characters.
 */
function promptHidden(promptLabel: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      reject(
        new Error(
          "Interactive TTY required for hidden password input. Run `npx tsx scripts/bootstrap-admin.ts` directly in your terminal."
        )
      );
      return;
    }

    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(promptLabel);

    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";

    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
    };

    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          // Ctrl+C
          cleanup();
          stdout.write("\n");
          reject(new Error("Bootstrap cancelled by user."));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          // Backspace
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
          continue;
        }
        value += ch;
      }
    };

    stdin.on("data", onData);
  });
}

async function verifyPreconditions(normalizedEmail: string): Promise<void> {

  // 1. Refuse if any Administrator account already exists
  const [adminCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .where(eq(users.role, USER_ROLES.ADMIN));

  if ((adminCountRow?.count ?? 0) > 0) {
    throw new Error(
      "Precondition failed: An Administrator account already exists in public.users. Refusing to run bootstrap."
    );
  }

  // 2. Refuse if target email already exists in public.users (case-insensitive)
  const [existingPublicUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizedEmail}`)
    .limit(1);

  if (existingPublicUser) {
    throw new Error(
      `Precondition failed: Email ${normalizedEmail} already exists in public.users.`
    );
  }

  // 3. Refuse if target email already exists in Supabase Auth
  const adminSupabase = createAdminClient();
  if (!adminSupabase) {
    throw new Error(
      "Missing SUPABASE_SERVICE_ROLE_KEY or NEXT_PUBLIC_SUPABASE_URL in .env.local."
    );
  }

  let page = 1;
  const perPage = 200;
  while (true) {
    const { data, error } = await adminSupabase.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error("Unable to inspect Supabase Auth users during precondition check.");
    }
    const found = data.users.some(
      (u) => u.email?.toLowerCase() === normalizedEmail
    );
    if (found) {
      throw new Error(
        `Precondition failed: An Auth account already exists for ${normalizedEmail}.`
      );
    }
    if (data.users.length < perPage) {
      break;
    }
    page += 1;
  }
}

async function main() {
  if (process.env.ADMIN_PASSWORD || process.env.BOOTSTRAP_PASSWORD) {
    console.error(
      "Error: Passing passwords via environment variables is prohibited. Unset password env vars and use the interactive hidden prompt."
    );
    process.exit(1);
  }

  const target = parseAdminTarget();
  const targetRole = USER_ROLES.ADMIN;

  console.log("==================================================================");
  console.log("AegisFace AI — Initial Administrator Bootstrap");
  console.log(`Target Role : ${targetRole}`);
  console.log("==================================================================");

  await verifyPreconditions(target.email);
  console.log("[OK] Preconditions passed (0 existing admins, email unused in Auth & DB).");

  // Prompt interactively with hidden input
  const password = await promptHidden("Enter new Administrator password (hidden): ");
  const confirmPassword = await promptHidden("Confirm Administrator password (hidden): ");

  if (password !== confirmPassword) {
    throw new Error("Password confirmation does not match. No changes were made.");
  }

  const passwordErrors = validateStrongPassword(password);
  if (passwordErrors.length > 0) {
    throw new Error(
      `Password does not meet security requirements:\n- ${passwordErrors.join("\n- ")}`
    );
  }

  const adminSupabase = createAdminClient();
  if (!adminSupabase) {
    throw new Error("Supabase Admin client unavailable.");
  }

  console.log("Creating Supabase Auth account...");
  const { data: createdAuth, error: authError } =
    await adminSupabase.auth.admin.createUser({
      email: target.email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: target.fullName,
        role: targetRole,
      },
    });

  if (authError || !createdAuth.user) {
    throw new Error(
      `Supabase Auth account creation failed: ${authError?.message ?? "Unknown error"}`
    );
  }

  const createdAuthId = createdAuth.user.id;
  console.log("[OK] Supabase Auth user created.");

  try {
    await db.transaction(async (tx) => {
      const [insertedUser] = await tx
        .insert(users)
        .values({
          supabaseAuthId: createdAuthId,
          email: target.email,
          fullName: target.fullName,
          role: targetRole,
          status: "active",
          themePreference: "system",
        })
        .returning({ id: users.id });

      if (!insertedUser) {
        throw new Error("Failed to insert public.users record.");
      }

      await tx.insert(userProfiles).values({
        userId: insertedUser.id,
      });

      await logAudit(tx, {
        actorUserId: insertedUser.id,
        actorRole: USER_ROLES.ADMIN,
        action: "ADMIN_BOOTSTRAP_CREATED",
        entityType: "user",
        entityId: insertedUser.id,
        details: {
          bootstrap: true,
          role: targetRole,
        },
      });
    });

    console.log("[OK] public.users created.");
    console.log("[OK] public.user_profiles created.");
    console.log("[OK] public.audit_logs event (ADMIN_BOOTSTRAP_CREATED) recorded.");
    console.log("Bootstrap completed successfully.");
  } catch (dbErr) {
    console.error(
      "Database transaction failed after Auth user creation. Attempting rollback of newly created Auth user..."
    );
    try {
      const { error: rollbackErr } =
        await adminSupabase.auth.admin.deleteUser(createdAuthId);
      if (rollbackErr) {
        console.error(
          "CRITICAL: Auth rollback failed. Manual cleanup of the newly created Auth user is required."
        );
      } else {
        console.log("[OK] Rolled back newly created Auth user.");
      }
    } catch {
      console.error(
        "CRITICAL: Exception during Auth rollback. Manual cleanup of the newly created Auth user is required."
      );
    }
    throw dbErr;
  }
}

main()
  .then(() => process.exit(0))
  .catch((err: unknown) => {
    const message = err instanceof Error ? err.message : "Bootstrap failed.";
    console.error(`[ERROR] ${message}`);
    process.exit(1);
  });
