import { type ProjectInput, ProjectInputSchema } from "../afss.schema";
import { migrateProjectInputV1ToV2, migrateV1ToV2Preview, type ProjectInputV2Preview } from "./v1-to-v2";
import { migrateProjectInputV2ToV3 } from "./v2-to-v3";
import { migrateProjectInputV3ToV4 } from "./v3-to-v4";
import { migrateProjectInputV4ToV5 } from "./v4-to-v5";

export const CURRENT_SCHEMA_VERSION = 5 as const;

export type SchemaVersionMigrator = (payload: Record<string, unknown>) => unknown;

export interface ParseAndMigrateOptions {
  /**
   * When true, preserves `schemaVersion: 1` after Zod validation instead of upgrading to v5.
   */
  preserveV1?: boolean;
  /**
   * When true, preserves `schemaVersion: 2` (or upgrades `v1 -> v2`) instead of upgrading to v5.
   */
  preserveV2?: boolean;
  /**
   * When true, preserves `schemaVersion: 3` (or upgrades `v1/v2 -> v3`) instead of upgrading to v5.
   */
  preserveV3?: boolean;
  /**
   * When true, preserves `schemaVersion: 4` (or upgrades `v1/v2/v3 -> v4`) instead of upgrading to v5.
   */
  preserveV4?: boolean;
}

/**
 * Deterministic version-dispatch table for schema migrations (GM-25, GM-29, GM-42, GM-48).
 * Maps a payload's `schemaVersion` integer to a pure canonical normalizer/migrator.
 */
export const SCHEMA_VERSION_DISPATCH_TABLE: Readonly<Record<number, SchemaVersionMigrator>> = Object.freeze({
  1: (payload: Record<string, unknown>): ProjectInput =>
    migrateProjectInputV4ToV5(
      migrateProjectInputV3ToV4(
        migrateProjectInputV2ToV3(migrateProjectInputV1ToV2(ProjectInputSchema.parse(payload))),
      ),
    ),
  2: (payload: Record<string, unknown>): ProjectInput =>
    migrateProjectInputV4ToV5(
      migrateProjectInputV3ToV4(migrateProjectInputV2ToV3(ProjectInputSchema.parse(payload))),
    ),
  3: (payload: Record<string, unknown>): ProjectInput =>
    migrateProjectInputV4ToV5(migrateProjectInputV3ToV4(ProjectInputSchema.parse(payload))),
  4: (payload: Record<string, unknown>): ProjectInput =>
    migrateProjectInputV4ToV5(ProjectInputSchema.parse(payload)),
  5: (payload: Record<string, unknown>): ProjectInput => ProjectInputSchema.parse(payload),
});

/**
 * Parses and migrates a raw JSON payload (or JSON string) into a validated
 * canonical `ProjectInput` (`schemaVersion: 5` by default, US Customary units).
 * Legacy `schemaVersion: 1`, `2`, `3`, and `4` payloads deterministically upgrade
 * via `v1 -> v2 -> v3 -> v4 -> v5` unless `preserveV1`, `preserveV2`, `preserveV3`, or `preserveV4` is passed.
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
  if (rawVersion === 1 && options?.preserveV2) {
    return migrateProjectInputV1ToV2(ProjectInputSchema.parse(normalizedPayload));
  }
  if (rawVersion === 2 && options?.preserveV2) {
    return ProjectInputSchema.parse(normalizedPayload);
  }
  if (rawVersion === 1 && options?.preserveV3) {
    return migrateProjectInputV2ToV3(migrateProjectInputV1ToV2(ProjectInputSchema.parse(normalizedPayload)));
  }
  if (rawVersion === 2 && options?.preserveV3) {
    return migrateProjectInputV2ToV3(ProjectInputSchema.parse(normalizedPayload));
  }
  if (rawVersion === 3 && options?.preserveV3) {
    return ProjectInputSchema.parse(normalizedPayload);
  }
  if (rawVersion === 1 && options?.preserveV4) {
    return migrateProjectInputV3ToV4(
      migrateProjectInputV2ToV3(migrateProjectInputV1ToV2(ProjectInputSchema.parse(normalizedPayload))),
    );
  }
  if (rawVersion === 2 && options?.preserveV4) {
    return migrateProjectInputV3ToV4(migrateProjectInputV2ToV3(ProjectInputSchema.parse(normalizedPayload)));
  }
  if (rawVersion === 3 && options?.preserveV4) {
    return migrateProjectInputV3ToV4(ProjectInputSchema.parse(normalizedPayload));
  }
  if (rawVersion === 4 && options?.preserveV4) {
    return ProjectInputSchema.parse(normalizedPayload);
  }

  return ProjectInputSchema.parse(migrator(normalizedPayload));
}

export {
  migrateProjectInputV1ToV2,
  migrateProjectInputV2ToV3,
  migrateProjectInputV3ToV4,
  migrateProjectInputV4ToV5,
  migrateV1ToV2Preview,
  type ProjectInputV2Preview,
};
