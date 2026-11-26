import { type ProjectInput, ProjectInputSchema } from "../schema/afss.schema";
import { parseAndMigrateProjectInput } from "../schema/migrations/index";

export const PROJECT_LIBRARY_STORAGE_KEY = "cthugha_afss_project_library_v1" as const;
const IDB_DATABASE_NAME = "cthugha_afss_library_db" as const;
const IDB_STORE_NAME = "projects" as const;
const IDB_VERSION = 1;

export interface SavedProjectRecord {
  id: string;
  title: string;
  schemaVersion: number;
  updatedAtIso: string;
  payload: ProjectInput;
  remoteRevision?: string;
}

export interface CloudSyncAdapter {
  readonly kind: string;
  readonly isEnabled: boolean;
  listRemote?(): Promise<SavedProjectRecord[]>;
  pushRecord?(record: SavedProjectRecord): Promise<SavedProjectRecord>;
  deleteRecord?(id: string): Promise<void>;
}

/**
 * Default Tier 4 persistence adapter (GM-48): strictly local-first, zero outbound calls,
 * typed extension seam for future optional cloud sync providers.
 */
export class LocalOnlyCloudSyncAdapter implements CloudSyncAdapter {
  public readonly kind = "local-only";
  public readonly isEnabled = false;
}

const memoryFallbackMap = new Map<string, SavedProjectRecord>();

function hasIndexedDb(): boolean {
  return typeof globalThis !== "undefined" && typeof globalThis.indexedDB !== "undefined";
}

function getLocalStorageSafe(): Storage | null {
  if (typeof globalThis === "undefined") {
    return null;
  }
  try {
    const ls = (globalThis as { localStorage?: Storage }).localStorage;
    if (ls && typeof ls.getItem === "function" && typeof ls.setItem === "function") {
      return ls;
    }
  } catch {
    return null;
  }
  return null;
}

function generateRecordId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `proj_${Date.now().toString(36)}_${rand}`;
}

function normalizeRecord(raw: SavedProjectRecord): SavedProjectRecord {
  const migrated = parseAndMigrateProjectInput(raw.payload);
  return {
    id: raw.id,
    title: raw.title.trim() || migrated.projectMeta.title || "Untitled AFSS Project",
    schemaVersion: migrated.schemaVersion,
    updatedAtIso: raw.updatedAtIso || new Date().toISOString(),
    payload: migrated,
    ...(raw.remoteRevision ? { remoteRevision: raw.remoteRevision } : {}),
  };
}

function readRecordsFromFallback(): SavedProjectRecord[] {
  const ls = getLocalStorageSafe();
  if (ls) {
    try {
      const raw = ls.getItem(PROJECT_LIBRARY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return parsed
            .filter((item): item is SavedProjectRecord => Boolean(item && typeof item === "object"))
            .map((item) => normalizeRecord(item));
        }
      }
      return [];
    } catch {
      // Fall through to memory fallback
    }
  }
  return Array.from(memoryFallbackMap.values()).map((r) => normalizeRecord(r));
}

function writeRecordsToFallback(records: SavedProjectRecord[]): void {
  const ls = getLocalStorageSafe();
  if (ls) {
    try {
      ls.setItem(PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify(records));
      return;
    } catch {
      // Fall through to memory fallback
    }
  }
  memoryFallbackMap.clear();
  for (const r of records) {
    memoryFallbackMap.set(r.id, r);
  }
}

async function openLibraryDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) {
    return null;
  }
  return new Promise((resolve) => {
    try {
      const req = globalThis.indexedDB.open(IDB_DATABASE_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readAllIndexedDb(): Promise<SavedProjectRecord[] | null> {
  const db = await openLibraryDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, "readonly");
      const store = tx.objectStore(IDB_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? (req.result as SavedProjectRecord[]) : [];
        resolve(rows.map((r) => normalizeRecord(r)));
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function putIndexedDb(record: SavedProjectRecord): Promise<boolean> {
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, "readwrite");
      const store = tx.objectStore(IDB_STORE_NAME);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function deleteIndexedDb(id: string): Promise<boolean> {
  const db = await openLibraryDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, "readwrite");
      const store = tx.objectStore(IDB_STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export class ProjectLibraryStorage {
  public readonly syncAdapter: CloudSyncAdapter;

  constructor(syncAdapter: CloudSyncAdapter = new LocalOnlyCloudSyncAdapter()) {
    this.syncAdapter = syncAdapter;
  }

  public async listProjects(): Promise<SavedProjectRecord[]> {
    const idbRows = await readAllIndexedDb();
    const records = idbRows ?? readRecordsFromFallback();
    return [...records].sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  }

  public async getProject(id: string): Promise<SavedProjectRecord | null> {
    const all = await this.listProjects();
    return all.find((r) => r.id === id) ?? null;
  }

  public async saveProject(
    input: ProjectInput,
    opts?: { id?: string; title?: string },
  ): Promise<SavedProjectRecord> {
    const validated = ProjectInputSchema.parse(input);
    const migrated = parseAndMigrateProjectInput(validated);
    const title = opts?.title?.trim() || migrated.projectMeta.title.trim() || "Untitled AFSS Project";
    const id = opts?.id?.trim() || generateRecordId();
    const updatedPayload: ProjectInput = {
      ...migrated,
      projectMeta: {
        ...migrated.projectMeta,
        title,
      },
    };
    const record: SavedProjectRecord = {
      id,
      title,
      schemaVersion: updatedPayload.schemaVersion,
      updatedAtIso: new Date().toISOString(),
      payload: updatedPayload,
    };

    const storedInIdb = await putIndexedDb(record);
    if (!storedInIdb) {
      const existing = readRecordsFromFallback().filter((r) => r.id !== id);
      writeRecordsToFallback([record, ...existing]);
    }
    return record;
  }

  public async renameProject(id: string, newTitle: string): Promise<SavedProjectRecord | null> {
    const existing = await this.getProject(id);
    if (!existing) {
      return null;
    }
    const cleanTitle = newTitle.trim() || existing.title;
    return this.saveProject(existing.payload, { id: existing.id, title: cleanTitle });
  }

  public async duplicateProject(id: string): Promise<SavedProjectRecord | null> {
    const existing = await this.getProject(id);
    if (!existing) {
      return null;
    }
    const copyTitle = `${existing.title} (Copy)`;
    return this.saveProject(structuredClone(existing.payload), { title: copyTitle });
  }

  public async deleteProject(id: string): Promise<boolean> {
    const existing = await this.getProject(id);
    if (!existing) {
      return false;
    }
    const deletedInIdb = await deleteIndexedDb(id);
    if (!deletedInIdb) {
      const next = readRecordsFromFallback().filter((r) => r.id !== id);
      writeRecordsToFallback(next);
    }
    return true;
  }

  public async exportProjectJson(id: string): Promise<string | null> {
    const record = await this.getProject(id);
    if (!record) {
      return null;
    }
    return JSON.stringify(parseAndMigrateProjectInput(record.payload), null, 2);
  }
}

export const defaultProjectLibrary = new ProjectLibraryStorage();
