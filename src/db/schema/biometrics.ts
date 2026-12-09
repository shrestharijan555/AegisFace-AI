import {
  boolean,
  index,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { biometricConsentStatusEnum } from "./enums";
import { users } from "./users";

export const biometricConsents = pgTable(
  "biometric_consents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: biometricConsentStatusEnum("status").notNull(),
    isMinor: boolean("is_minor").default(true).notNull(),
    guardianName: varchar("guardian_name", { length: 255 }),
    guardianRelationship: varchar("guardian_relationship", { length: 64 }),
    guardianConsentVerified: boolean("guardian_consent_verified").default(false).notNull(),
    recordedByUserId: uuid("recorded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    consentNotes: text("consent_notes"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ix_biometric_consents_user_recorded").on(table.userId, table.recordedAt),
  ]
);

export const faceTemplates = pgTable(
  "face_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    encryptedTemplate: text("encrypted_template").notNull(),
    templateHash: varchar("template_hash", { length: 64 }).notNull(),
    algorithmVersion: varchar("algorithm_version", { length: 64 }).notNull(),
    samplesCount: integer("samples_count").notNull(),
    qualityScore: real("quality_score").notNull(),
    consentId: uuid("consent_id")
      .notNull()
      .references(() => biometricConsents.id, { onDelete: "restrict" }),
    enrolledByUserId: uuid("enrolled_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    retentionExpiresAt: timestamp("retention_expires_at", {
      withTimezone: true,
    }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("ix_face_templates_retention").on(table.retentionExpiresAt)]
);
