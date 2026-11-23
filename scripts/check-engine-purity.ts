import fs from "node:fs";
import path from "node:path";

const ROOT_DIR = process.cwd();
const ENGINE_DIR = path.resolve(ROOT_DIR, "src", "engine");
const ALLOWED_DIRS = [
  path.resolve(ROOT_DIR, "src", "engine"),
  path.resolve(ROOT_DIR, "src", "schema"),
  path.resolve(ROOT_DIR, "src", "data"),
];

const FORBIDDEN_GLOBALS_REGEX =
  /\b(?:window|document|localStorage|sessionStorage|navigator|location|XMLHttpRequest|fetch)\b/g;

interface PurityViolation {
  file: string;
  line: number;
  specifier: string;
  reason: string;
}

function collectTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(fullPath);
    }
  }
  return files.sort();
}

function stripCommentsAndStringsForGlobalScan(source: string): string {
  // Remove block comments, line comments, and string literals while preserving newlines for line numbers
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/\/\/.*$/gm, "")
    .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, '""');
}

function extractImportSpecifiers(source: string): Array<{ specifier: string; line: number }> {
  const results: Array<{ specifier: string; line: number }> = [];
  const uncommented = source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/\/\/.*$/gm, "");

  // Match static import/export-from statements: import ... from '...' or import '...' or export ... from '...'
  const staticImportRegex = /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const match of uncommented.matchAll(staticImportRegex)) {
    const specifier = match[1];
    const index = match.index ?? 0;
    const line = uncommented.slice(0, index).split("\n").length;
    results.push({ specifier, line });
  }

  // Match dynamic import('...') or require('...')
  const dynamicImportRegex = /\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of uncommented.matchAll(dynamicImportRegex)) {
    const specifier = match[1];
    const index = match.index ?? 0;
    const line = uncommented.slice(0, index).split("\n").length;
    results.push({ specifier, line });
  }

  return results;
}

function isResolvedPathAllowed(resolvedPath: string): boolean {
  const normalizedTarget = path.normalize(resolvedPath);
  return ALLOWED_DIRS.some((allowedDir) => {
    const normalizedAllowed = path.normalize(allowedDir);
    return (
      normalizedTarget === normalizedAllowed || normalizedTarget.startsWith(normalizedAllowed + path.sep)
    );
  });
}

function verifyImportSpecifier(filePath: string, specifier: string): { allowed: boolean; reason: string } {
  if (specifier.startsWith("node:")) {
    return {
      allowed: false,
      reason: `Forbidden Node built-in import "${specifier}" inside pure physics engine`,
    };
  }

  if (!specifier.startsWith(".")) {
    return {
      allowed: false,
      reason: `Forbidden external/bare package or runtime import "${specifier}" (only relative imports to src/engine, src/schema, or src/data are permitted)`,
    };
  }

  const resolvedTarget = path.resolve(path.dirname(filePath), specifier);
  if (!isResolvedPathAllowed(resolvedTarget)) {
    const relTarget = path.relative(ROOT_DIR, resolvedTarget).replace(/\\/g, "/");
    return {
      allowed: false,
      reason: `Relative import "${specifier}" resolves to "${relTarget}", which is outside src/engine/, src/schema/, and src/data/`,
    };
  }

  return { allowed: true, reason: "OK" };
}

function main(): void {
  if (!fs.existsSync(ENGINE_DIR)) {
    console.error(`[ENGINE PURITY] FAIL: Directory not found: ${ENGINE_DIR}`);
    process.exit(1);
  }

  const engineFiles = collectTsFiles(ENGINE_DIR);
  if (engineFiles.length === 0) {
    console.error("[ENGINE PURITY] FAIL: No TypeScript files found under src/engine/");
    process.exit(1);
  }

  const violations: PurityViolation[] = [];
  let totalImportsChecked = 0;

  for (const filePath of engineFiles) {
    const relFile = path.relative(ROOT_DIR, filePath).replace(/\\/g, "/");
    const source = fs.readFileSync(filePath, "utf8");
    const imports = extractImportSpecifiers(source);

    for (const imp of imports) {
      totalImportsChecked++;
      const check = verifyImportSpecifier(filePath, imp.specifier);
      if (!check.allowed) {
        violations.push({
          file: relFile,
          line: imp.line,
          specifier: imp.specifier,
          reason: check.reason,
        });
      }
    }

    // Also verify no direct DOM/Web storage globals are referenced in code
    const strippedCode = stripCommentsAndStringsForGlobalScan(source);
    for (const match of strippedCode.matchAll(FORBIDDEN_GLOBALS_REGEX)) {
      const globalName = match[0];
      const index = match.index ?? 0;
      const line = strippedCode.slice(0, index).split("\n").length;
      violations.push({
        file: relFile,
        line,
        specifier: globalName,
        reason: `Forbidden browser/DOM global "${globalName}" referenced inside pure physics engine`,
      });
    }
  }

  console.log("======================================================================");
  console.log(" CTHUGHA L0-LOCKED Engine Purity Verification (check-engine-purity)");
  console.log("======================================================================");
  console.log(`Scanned files (${engineFiles.length}):`);
  for (const filePath of engineFiles) {
    console.log(`  - ${path.relative(ROOT_DIR, filePath).replace(/\\/g, "/")}`);
  }
  console.log(`Total import specifiers verified: ${totalImportsChecked}`);
  console.log("Allowed import boundaries: src/engine/**, src/schema/**, src/data/**");

  if (violations.length > 0) {
    console.error(`\n[ENGINE PURITY] FAIL: Found ${violations.length} purity violation(s):`);
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line} [${v.specifier}] -> ${v.reason}`);
    }
    process.exit(1);
  }

  console.log("\n[ENGINE PURITY] PASS: 0 violations. src/engine/ is 100% pure and UI-decoupled.");
  process.exit(0);
}

main();
