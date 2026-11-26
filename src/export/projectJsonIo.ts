import { type ProjectInput, ProjectInputSchema } from "../schema/afss.schema";
import {
  migrateProjectInputV1ToV2,
  migrateProjectInputV2ToV3,
  parseAndMigrateProjectInput,
} from "../schema/migrations/index";

export function serializeProjectToJson(input: ProjectInput): string {
  const migratedV2 = migrateProjectInputV1ToV2(ProjectInputSchema.parse(input));
  const migratedV3 = migrateProjectInputV2ToV3(migratedV2);
  return JSON.stringify(migratedV3, null, 2);
}

export function parseProjectFromJson(jsonText: string): ProjectInput {
  return parseAndMigrateProjectInput(jsonText);
}

function sanitizeFileSlug(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "afss-project";
}

export function downloadProjectJsonFile(input: ProjectInput): void {
  const jsonText = serializeProjectToJson(input);
  const filename = `${sanitizeFileSlug(input.projectMeta.title)}.afss.json`;
  const blob = new Blob([jsonText], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function readProjectJsonFile(file: File): Promise<ProjectInput> {
  let text: string;
  if (typeof file.text === "function") {
    text = await file.text();
  } else {
    text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(reader.error ?? new Error("Failed to read project JSON file."));
      reader.readAsText(file);
    });
  }
  return parseProjectFromJson(text);
}
