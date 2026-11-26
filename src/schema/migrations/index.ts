import { type ProjectInput, ProjectInputSchema } from "../afss.schema";
import { migrateProjectInputV1ToV2, migrateV1ToV2Preview, type ProjectInputV2Preview } from "./v1-to-v2";

export const CURRENT_SCHEMA_VERSION = 2 as const;

export type SchemaVersionMigrator = (payload: Record<string, unknown>) => unknown;

export interface ParseAndMigrateOptions {
  /**
   * When true, preserves `schemaVersion: 1` after Zod validation instead of
   * upgrading to `schemaVersion: 2`.
   */
  preserveV1?: boolean;
}

/**
 * Deterministic version-dispatch table for schema migrations (GM-25, GM-29).
 * Maps a payload's `schemaVersion` integer to a pure canonical normalizer/migrator.
 */
export const SCHEMA_VERSION_DISPATCH_TABLE: Readonly<Record<number, SchemaVersionMigrator>> = Object.freeze({
  1: (payload: Record<string, unknown>): ProjectInput =>
    migrateProjectInputV1ToV2(ProjectInputSchema.parse(payload)),
  2: (payload: Record<string, unknown>): ProjectInput => ProjectInputSchema.parse(payload),
});

/**
 * Parses and migrates a raw JSON payload (or JSON string) into a validated
 * canonical `ProjectInput` (`schemaVersion: 2` by default, US Customary units).
 * Legacy `schemaVersion: 1` payloads are deterministically upgraded via
 * `migrateProjectInputV1ToV2` unless `{ preserveV1: true }` is passed.
 */
export function parseAndMigrateProjectInput(
  rawJson: unknown,
  options?: ParseAndMigrateOptions,
): ProjectInput {
  let candidate: unknown = rawJson;

  if (typeof rawJson === "string") {
    try {
      candidate = JSON.parse(rawJson);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`Invalid JSON string passed to parseAndMigrateProjectInput: ${detail}`);
    }
  }

  if (typeof candidate !== "object" || candidate === null || Array.isArray(candidate)) {
    throw new Error("Invalid project input payload: expected a non-null JSON object.");
  }

  const record = candidate as Record<string, unknown>;
  const rawVersion = record.schemaVersion ?? CURRENT_SCHEMA_VERSION;

  if (typeof rawVersion !== "number" || !Number.isInteger(rawVersion)) {
    throw new Error(`Invalid schemaVersion "${String(rawVersion)}": expected an integer schema version.`);
  }

  const migrator = SCHEMA_VERSION_DISPATCH_TABLE[rawVersion];
  if (!migrator) {
    const supportedVersions = Object.keys(SCHEMA_VERSION_DISPATCH_TABLE).join(", ");
    throw new Error(`Unsupported schemaVersion ${rawVersion}. Supported versions: [${supportedVersions}].`);
  }

  const normalizedPayload =
    record.schemaVersion === undefined ? { ...record, schemaVersion: rawVersion } : record;

  if (rawVersion === 1 && options?.preserveV1) {
    return ProjectInputSchema.parse(normalizedPayload);
  }

  return ProjectInputSchema.parse(migrator(normalizedPayload));
}

export { migrateProjectInputV1ToV2, migrateV1ToV2Preview, type ProjectInputV2Preview };
