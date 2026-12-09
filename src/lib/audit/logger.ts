import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import type { db } from "@/db";
import * as schema from "@/db/schema";
import { auditLogs } from "@/db/schema";
import type { UserRole } from "@/config/roles";

export type DbExecutor =
  | PostgresJsDatabase<typeof schema>
  | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface AuditLogInput {
  actorUserId?: string | null;
  actorRole?: UserRole | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/**
 * Immutable audit log writer.
 * Accepts either the primary Drizzle db client or an active transaction executor (tx).
 */
export async function logAudit(
  executor: DbExecutor,
  input: AuditLogInput
): Promise<void> {
  try {
    await executor.insert(auditLogs).values({
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      details: input.details ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    });
  } catch (error) {
    console.error("Failed to persist audit log entry:", error, {
      action: input.action,
      entityType: input.entityType,
    });
  }
}
