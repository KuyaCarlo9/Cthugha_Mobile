import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

type GovernanceLevel = "L0-LOCKED" | "L1-GRILL-ME" | "L2-GUARDED" | "L3-OPEN";

interface UnlockTokenPayload {
  active: boolean;
  token: string;
  ledgerIds?: string[];
  authorizedBy?: string;
}

const ROOT_DIR = process.cwd();
const MASTER_PLAN_PATH = path.resolve(ROOT_DIR, "MASTER_PLAN.md");
const UNLOCK_TOKEN_REL_PATH = ".agents/unlock-token.json";
const UNLOCK_TOKEN_ABS_PATH = path.resolve(ROOT_DIR, UNLOCK_TOKEN_REL_PATH);

const REQUIRED_L0_FILES: readonly string[] = [
  "src/engine/index.ts",
  "src/engine/units.ts",
  "src/engine/geometry.ts",
  "src/engine/network.ts",
  "src/engine/hydraulics.ts",
  "src/engine/equipment.ts",
  "src/engine/validator.ts",
  "src/engine/valves.ts",
  "src/engine/graphSolver.ts",
  "src/engine/autoSizer.ts",
  "src/engine/standpipe.ts",
  "src/engine/npshAndTank.ts",
  "src/engine/spatialDetector.ts",
  "src/engine/spatialValidator.ts",
  "src/engine/sprinklerRecommender.ts",
  "src/engine/griddedSolver.ts",
  "src/engine/storage.ts",
  "src/engine/multiPumpAndPrv.ts",
  "src/engine/boqAndHangers.ts",
  "src/engine/permitGate.ts",
  "src/engine/multiFloorEnvelope.ts",
  "src/engine/programOfWorks.ts",
  "src/data/standards/nfpa13-2022.json",
  "src/data/standards/nfpa14-2019.json",
  "src/data/standards/nfpa20-2022.json",
  "src/data/standards/nfpa22-2023.json",
  "src/data/standards/ra9514-rirr-2019.json",
  "tests/golden/tier1-golden.spec.ts",
  "tests/golden/tier2-golden.spec.ts",
  "tests/golden/tier3-golden.spec.ts",
  "tests/golden/tier4-golden.spec.ts",
  "tests/golden/tier5-golden.spec.ts",
];

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "coverage",
  "playwright-report",
  "test-results",
]);

function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

/**
 * Classifies any workspace-relative path into L0-LOCKED, L1-GRILL-ME, L2-GUARDED, or L3-OPEN
 * per MASTER_PLAN.md §3.1 and GM-14 / GM-16 / GM-28.
 */
export function classifyWorkspacePath(relPathRaw: string): GovernanceLevel {
  const relPath = normalizeRelPath(relPathRaw);

  // L0-LOCKED: Physics & Standards Core + Golden Tests (GM-14, GM-16, GM-28)
  if (
    relPath.startsWith("src/engine/") ||
    relPath.startsWith("src/data/standards/") ||
    relPath.startsWith("tests/golden/")
  ) {
    return "L0-LOCKED";
  }

  // L1-GRILL-ME: Contracts, Catalogs, Governance, Scripts, E2E Gates (GM-14, GM-16, GM-28)
  if (
    relPath === "MASTER_PLAN.md" ||
    relPath === "CODEOWNERS" ||
    relPath.startsWith("src/schema/") ||
    relPath.startsWith("src/data/catalogs/") ||
    relPath.startsWith("scripts/") ||
    relPath.startsWith("e2e/") ||
    relPath.startsWith(".agents/rules/") ||
    relPath.startsWith(".agents/") ||
    relPath.startsWith(".github/workflows/")
  ) {
    return "L1-GRILL-ME";
  }

  // L3-OPEN: Presentational UI Primitives, Styles & Static Docs (GM-14, GM-28)
  if (
    relPath.startsWith("src/components/ui/") ||
    relPath.startsWith("src/styles/") ||
    relPath.startsWith("public/") ||
    relPath.startsWith("docs/")
  ) {
    return "L3-OPEN";
  }

  // L2-GUARDED: State, Features, Export, Unit/Property Tests, Root Configs & Default Fallback (GM-14, GM-28)
  return "L2-GUARDED";
}

function collectWorkspaceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    const relPath = normalizeRelPath(path.relative(ROOT_DIR, fullPath));

    // Ignore transient .agents/unlock-token.json per MASTER_PLAN.md §3.3
    if (relPath === UNLOCK_TOKEN_REL_PATH) {
      continue;
    }

    if (entry.isDirectory()) {
      results.push(...collectWorkspaceFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(relPath);
    }
  }

  return results.sort();
}

function runGitCommand(cmd: string): string {
  try {
    return execSync(cmd, {
      cwd: ROOT_DIR,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
  } catch {
    return "";
  }
}

function getModifiedAndUntrackedFiles(): string[] {
  const changed = new Set<string>();

  const diffHead = runGitCommand("git diff --name-only HEAD");
  if (diffHead) {
    for (const line of diffHead.split(/\r?\n/)) {
      const normalized = normalizeRelPath(line.trim());
      if (normalized && normalized !== UNLOCK_TOKEN_REL_PATH) {
        changed.add(normalized);
      }
    }
  }

  const untracked = runGitCommand("git ls-files --others --exclude-standard");
  if (untracked) {
    for (const line of untracked.split(/\r?\n/)) {
      const normalized = normalizeRelPath(line.trim());
      if (normalized && normalized !== UNLOCK_TOKEN_REL_PATH) {
        changed.add(normalized);
      }
    }
  }

  return Array.from(changed).sort();
}

function verifyMasterPlanLedgerAndErrata(errors: string[]): {
  gmFound: string[];
  errFound: string[];
} {
  const gmFound: string[] = [];
  const errFound: string[] = [];

  if (!fs.existsSync(MASTER_PLAN_PATH)) {
    errors.push("MASTER_PLAN.md is missing from the repository root.");
    return { gmFound, errFound };
  }

  const content = fs.readFileSync(MASTER_PLAN_PATH, "utf8");

  for (let i = 1; i <= 58; i++) {
    const id = `GM-${String(i).padStart(2, "0")}`;
    const rowRegex = new RegExp(`\\|\\s*\\*\\*${id}\\*\\*\\s*\\|`);
    if (rowRegex.test(content)) {
      gmFound.push(id);
    } else {
      errors.push(`MASTER_PLAN.md is missing Decision Ledger row for ${id}.`);
    }
  }

  for (let i = 1; i <= 6; i++) {
    const id = `ERR-${String(i).padStart(2, "0")}`;
    const rowRegex = new RegExp(`\\|\\s*\\*\\*${id}\\*\\*\\s*\\|`);
    if (rowRegex.test(content)) {
      errFound.push(id);
    } else {
      errors.push(`MASTER_PLAN.md is missing Source Transcript Errata row for ${id}.`);
    }
  }

  return { gmFound, errFound };
}

function verifyRequiredL0Files(errors: string[]): string[] {
  const existing: string[] = [];
  for (const reqFile of REQUIRED_L0_FILES) {
    const absPath = path.resolve(ROOT_DIR, reqFile);
    if (fs.existsSync(absPath)) {
      existing.push(reqFile);
    } else {
      errors.push(`Required L0-LOCKED file is missing: ${reqFile}`);
    }
  }
  return existing;
}

function verifyUnlockTokenAndGitTags(
  errors: string[],
  gmFoundSet: Set<string>,
  changedFiles: string[],
): {
  tokenStatus: string;
  v1TagExists: boolean;
  v2TagExists: boolean;
  v3TagExists: boolean;
  v4TagExists: boolean;
} {
  const v1TagOutput = runGitCommand('git tag -l "v1.0.0"');
  const v1TagExists = v1TagOutput.split(/\r?\n/).some((t) => t.trim() === "v1.0.0");

  const v2TagOutput = runGitCommand('git tag -l "v2.0.0"');
  const v2TagExists = v2TagOutput.split(/\r?\n/).some((t) => t.trim() === "v2.0.0");

  const v3TagOutput = runGitCommand('git tag -l "v3.0.0"');
  const v3TagExists = v3TagOutput.split(/\r?\n/).some((t) => t.trim() === "v3.0.0");

  const v4TagOutput = runGitCommand('git tag -l "v4.0.0"');
  const v4TagExists = v4TagOutput.split(/\r?\n/).some((t) => t.trim() === "v4.0.0");

  let unlockPayload: UnlockTokenPayload | null = null;
  if (fs.existsSync(UNLOCK_TOKEN_ABS_PATH)) {
    try {
      const raw = fs.readFileSync(UNLOCK_TOKEN_ABS_PATH, "utf8");
      unlockPayload = JSON.parse(raw) as UnlockTokenPayload;
    } catch (err) {
      errors.push(`Failed to parse ${UNLOCK_TOKEN_REL_PATH}: ${String(err)}`);
    }
  }

  const tokenRegex = /^UNLOCK\s+L0\s+(BOOTSTRAP-T([1-4])|[^\s]+)\s+(GM-\d{2,})$/;
  let tokenStatus = "No active unlock token (.agents/unlock-token.json inactive or absent)";

  if (unlockPayload?.active) {
    const match = unlockPayload.token.trim().match(tokenRegex);
    if (!match) {
      errors.push(
        `Invalid L0 unlock token format in ${UNLOCK_TOKEN_REL_PATH}: "${unlockPayload.token}". Expected "UNLOCK L0 <path1,path2|BOOTSTRAP-Tn> GM-xx".`,
      );
    } else {
      const scopeOrBootstrap = match[1];
      const bootstrapTier = match[2];
      const gmId = match[3];
      tokenStatus = `Active (${unlockPayload.token})`;

      if (!gmFoundSet.has(gmId)) {
        errors.push(
          `Unlock token references ${gmId}, which is not recorded in MASTER_PLAN.md Decision Ledger.`,
        );
      }

      if (scopeOrBootstrap === "BOOTSTRAP-T1" || bootstrapTier === "1") {
        if (v1TagExists) {
          errors.push(
            'Post-Release Bootstrap Lockout Violation (GM-15 / §3.3): BOOTSTRAP-T1 token cannot be active after git tag "v1.0.0" exists.',
          );
        }
      } else if (scopeOrBootstrap === "BOOTSTRAP-T2" || bootstrapTier === "2") {
        if (v2TagExists) {
          errors.push(
            'Post-Release Bootstrap Lockout Violation (GM-15 / §3.3): BOOTSTRAP-T2 token cannot be active after git tag "v2.0.0" exists.',
          );
        }
      } else if (scopeOrBootstrap === "BOOTSTRAP-T3" || bootstrapTier === "3") {
        if (v3TagExists) {
          errors.push(
            'Post-Release Bootstrap Lockout Violation (GM-15 / §3.3): BOOTSTRAP-T3 token cannot be active after git tag "v3.0.0" exists.',
          );
        }
      } else if (scopeOrBootstrap === "BOOTSTRAP-T4" || bootstrapTier === "4") {
        if (v4TagExists) {
          errors.push(
            'Post-Release Bootstrap Lockout Violation (GM-15 / §3.3): BOOTSTRAP-T4 token cannot be active after git tag "v4.0.0" exists.',
          );
        }
      } else if (bootstrapTier) {
        const tagOut = runGitCommand(`git tag -l "v${bootstrapTier}.0.0"`);
        const tierTagExists = tagOut.split(/\r?\n/).some((t) => t.trim() === `v${bootstrapTier}.0.0`);
        if (tierTagExists) {
          errors.push(
            `Post-Release Bootstrap Lockout Violation: BOOTSTRAP-T${bootstrapTier} token cannot be active after git tag "v${bootstrapTier}.0.0" exists.`,
          );
        }
      } else {
        // Specific path CSV unlock post-bootstrap
        const allowedPrefixes = scopeOrBootstrap
          .split(",")
          .map((s) => normalizeRelPath(s.trim()))
          .filter(Boolean);
        const modifiedL0 = changedFiles.filter((f) => classifyWorkspacePath(f) === "L0-LOCKED");

        for (const modFile of modifiedL0) {
          const isCovered = allowedPrefixes.some(
            (prefix) => modFile === prefix || modFile.startsWith(prefix),
          );
          if (!isCovered) {
            errors.push(
              `Modified L0-LOCKED file "${modFile}" is not covered by unlock token scope "${scopeOrBootstrap}".`,
            );
          }
        }

        // Golden Co-Modification Rule (post-v1.0.0)
        if (v1TagExists) {
          const touchesEngineOrStandards = modifiedL0.some(
            (f) => f.startsWith("src/engine/") || f.startsWith("src/data/standards/"),
          );
          const touchesGolden = modifiedL0.some((f) => f.startsWith("tests/golden/"));
          if (touchesEngineOrStandards && !touchesGolden) {
            errors.push(
              "Golden Co-Modification Rule Violation (§3.3): Modifying src/engine/** or src/data/standards/** post-v1.0.0 requires a corresponding golden test update in tests/golden/**.",
            );
          }
        }
      }
    }
  } else {
    // If no active unlock token, check if any tracked L0-LOCKED file has uncommitted edits against HEAD
    const diffHead = runGitCommand("git diff --name-only HEAD");
    const trackedModifiedL0 = diffHead
      .split(/\r?\n/)
      .map((s) => normalizeRelPath(s.trim()))
      .filter((f) => f.length > 0 && classifyWorkspacePath(f) === "L0-LOCKED");

    if (trackedModifiedL0.length > 0) {
      errors.push(
        `L0-LOCKED files modified without an active UNLOCK L0 token: ${trackedModifiedL0.join(", ")}`,
      );
    }
  }

  return { tokenStatus, v1TagExists, v2TagExists, v3TagExists, v4TagExists };
}

function main(): void {
  const errors: string[] = [];

  // 1. Classify all workspace files across the 4 governance levels
  const allFiles = collectWorkspaceFiles(ROOT_DIR);
  const classified: Record<GovernanceLevel, string[]> = {
    "L0-LOCKED": [],
    "L1-GRILL-ME": [],
    "L2-GUARDED": [],
    "L3-OPEN": [],
  };

  for (const file of allFiles) {
    const level = classifyWorkspacePath(file);
    classified[level].push(file);
  }

  // 2. Verify MASTER_PLAN.md Decision Ledger (GM-01..GM-42) & Errata (ERR-01..ERR-06)
  const { gmFound, errFound } = verifyMasterPlanLedgerAndErrata(errors);

  // 3. Verify all required L0-LOCKED files exist
  const verifiedL0Files = verifyRequiredL0Files(errors);

  // 4. Verify git tags & unlock-token.json rules
  const changedFiles = getModifiedAndUntrackedFiles();
  const { tokenStatus, v1TagExists, v2TagExists, v3TagExists, v4TagExists } = verifyUnlockTokenAndGitTags(
    errors,
    new Set(gmFound),
    changedFiles,
  );

  // 5. Print Detailed 4-Axis Governance Report
  console.log("======================================================================");
  console.log(" CTHUGHA 4-Axis Edit-Access Governance Report (check-governance)");
  console.log("======================================================================");
  console.log(`Workspace Root      : ${ROOT_DIR}`);
  console.log(`MASTER_PLAN.md      : ${fs.existsSync(MASTER_PLAN_PATH) ? "PRESENT" : "MISSING"}`);
  console.log(`Decision Ledger     : ${gmFound.length}/58 (GM-01..GM-58)`);
  console.log(`Transcript Errata   : ${errFound.length}/6  (ERR-01..ERR-06)`);
  console.log(`Required L0 Files   : ${verifiedL0Files.length}/${REQUIRED_L0_FILES.length} verified`);
  console.log(
    `Git Tag v1.0.0      : ${v1TagExists ? "TAGGED (BOOTSTRAP-T1 Closed)" : "NOT TAGGED (Pre-Release)"}`,
  );
  console.log(
    `Git Tag v2.0.0      : ${v2TagExists ? "TAGGED (BOOTSTRAP-T2 Closed)" : "NOT TAGGED (Pre-Release)"}`,
  );
  console.log(
    `Git Tag v3.0.0      : ${v3TagExists ? "TAGGED (BOOTSTRAP-T3 Closed)" : "NOT TAGGED (Pre-Release)"}`,
  );
  console.log(
    `Git Tag v4.0.0      : ${v4TagExists ? "TAGGED (BOOTSTRAP-T4 Closed)" : "NOT TAGGED (Pre-Release)"}`,
  );
  console.log(`Unlock Token State  : ${tokenStatus}`);
  console.log("----------------------------------------------------------------------");
  console.log(" Workspace File Classification Summary (Transient token excluded):");
  console.log(`  - L0-LOCKED   : ${classified["L0-LOCKED"].length} file(s)`);
  for (const f of classified["L0-LOCKED"]) {
    console.log(`      [L0] ${f}`);
  }
  console.log(`  - L1-GRILL-ME : ${classified["L1-GRILL-ME"].length} file(s)`);
  for (const f of classified["L1-GRILL-ME"]) {
    console.log(`      [L1] ${f}`);
  }
  console.log(`  - L2-GUARDED  : ${classified["L2-GUARDED"].length} file(s)`);
  for (const f of classified["L2-GUARDED"]) {
    console.log(`      [L2] ${f}`);
  }
  console.log(`  - L3-OPEN     : ${classified["L3-OPEN"].length} file(s)`);
  for (const f of classified["L3-OPEN"]) {
    console.log(`      [L3] ${f}`);
  }
  console.log("----------------------------------------------------------------------");

  if (errors.length > 0) {
    console.error(`\n[GOVERNANCE] FAIL: Found ${errors.length} governance violation(s):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log("\n[GOVERNANCE] PASS: All 4-Axis Edit-Access Governance invariants satisfied.");
  process.exit(0);
}

main();
