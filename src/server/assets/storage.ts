import { createReadStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

/**
 * Object-storage abstraction. Phase 2 ships the `local` driver (files on disk, outside /public,
 * served only through an authenticated route). An S3-compatible driver (R2 / S3 / B2) will be
 * added when bucket credentials are provided. Until then, `local` is refused in production
 * because serverless filesystems (e.g. Vercel) are ephemeral.
 */
export interface StorageDriver {
  readonly name: string;
  /** Moves a fully validated temp file into permanent storage under `key`. */
  commit(tempPath: string, key: string): Promise<void>;
  read(key: string): Promise<{ stream: ReadableStream<Uint8Array>; size: number }>;
  remove(key: string): Promise<void>;
  /** Local scratch directory for in-progress uploads. */
  tempDir(): Promise<string>;
}

function rootDir() {
  // Runtime data directory, not source code: tell Turbopack not to trace it into the server bundle.
  return path.resolve(/*turbopackIgnore: true*/ process.env.LOCAL_STORAGE_DIR || "./storage");
}

/** Storage keys are generated server-side; this guard rejects anything that could escape the root. */
function safePath(key: string) {
  if (!/^[a-z0-9/_-]+$/i.test(key) || key.includes("..")) throw new Error("Invalid storage key");
  const full = path.resolve(rootDir(), "objects", key);
  if (!full.startsWith(path.resolve(rootDir(), "objects") + path.sep)) throw new Error("Invalid storage key");
  return full;
}

const localDriver: StorageDriver = {
  name: "local",
  async tempDir() {
    const dir = path.join(rootDir(), "tmp");
    await mkdir(dir, { recursive: true });
    return dir;
  },
  async commit(tempPath, key) {
    const dest = safePath(key);
    await mkdir(path.dirname(dest), { recursive: true });
    await rename(tempPath, dest);
  },
  async read(key) {
    const full = safePath(key);
    const { size } = await stat(full);
    return { stream: Readable.toWeb(createReadStream(full)) as ReadableStream<Uint8Array>, size };
  },
  async remove(key) {
    await rm(safePath(key), { force: true });
  },
};

export function storage(): StorageDriver {
  const driver = process.env.STORAGE_DRIVER || "local";
  if (driver !== "local") throw new Error(`Storage driver "${driver}" is not implemented yet. See DEVELOPMENT-REPORT.md.`);
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_STORAGE !== "1") {
    throw new Error("The local storage driver is not allowed in production. Configure S3-compatible storage.");
  }
  return localDriver;
}
