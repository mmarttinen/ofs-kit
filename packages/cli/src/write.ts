import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import type { OutputFile } from "@ofs-kit/claude-code";

export interface FileChange {
  path: string;
  action: "create" | "update" | "delete" | "unchanged";
}

export interface FileConflict {
  path: string;
  reason: string;
  /** False when `--force` does not override it. */
  forceable: boolean;
}

export interface WritePlan {
  changes: FileChange[];
  conflicts: FileConflict[];
}

/** Records which files ofs-kit wrote. Without `force`, it changes and deletes no others. */
export const MANIFEST = ".claude/ofs-kit.json";

/** Path → the hashes of what ofs-kit wrote there: two after an interrupted run, which may or may not have got to the file. */
type Owned = Map<string, string[]>;

const errorCode = (err: unknown) => (err as NodeJS.ErrnoException).code;
const hash = (content: Uint8Array) => createHash("sha256").update(content).digest("hex");

/** Manifest paths come from the repository, so only plain paths where ofs-kit writes are acted on. */
const isOwnPath = (path: string) => /^\.claude\/(agents|skills)\/./.test(path) && posix.normalize(path) === path;

async function readManifest(out: string): Promise<Owned> {
  let text: string;
  try {
    text = await readFile(join(out, MANIFEST), "utf8");
  } catch (err) {
    if (errorCode(err) === "ENOENT") return new Map();
    throw err;
  }
  const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    // reported below, like any other unusable manifest
  }
  if (!isRecord(manifest) || !isRecord(manifest.files) || !(manifest.pending === undefined || isRecord(manifest.pending))) {
    throw new Error(`${MANIFEST} is damaged (an unresolved merge?). Restore it from version control, or delete it and use --force`);
  }
  const owned: Owned = new Map();
  for (const [path, h] of [...Object.entries(manifest.files), ...Object.entries(manifest.pending ?? {})]) {
    if (typeof h === "string" && isOwnPath(path)) owned.set(path, [...(owned.get(path) ?? []), h]);
  }
  return owned;
}

/** Writes through a temporary file, so an interrupted write never leaves half a file. */
async function replaceFile(target: string, content: Uint8Array | string, mode?: number): Promise<void> {
  const temp = `${target}.ofs-kit-tmp`;
  try {
    await writeFile(temp, content);
    if (mode !== undefined) await chmod(temp, mode);
    await rename(temp, target);
  } catch (err) {
    await rm(temp, { force: true }).catch(() => undefined); // the write error is the one to report
    throw err;
  }
}

async function writeManifest(out: string, files: Record<string, string>, pending?: Record<string, string>): Promise<void> {
  const comment = "Files written by `ofs-kit compile`, with their SHA-256. Commit this file, so later runs know which files they may replace.";
  await mkdir(dirname(join(out, MANIFEST)), { recursive: true });
  await replaceFile(join(out, MANIFEST), `${JSON.stringify({ comment, files, ...(pending ? { pending } : {}) }, null, 2)}\n`);
}

type Current = { kind: "missing" } | { kind: "file"; hash: string; executable: boolean; id: string } | { kind: "blocked"; reason: string };

/**
 * What is at `path`, once the files in `leaving` are deleted. Never looks
 * through a symlink: it could lead out of the repository.
 */
async function inspect(out: string, path: string, leaving: ReadonlySet<string> = new Set()): Promise<Current> {
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const part = parts.slice(0, i).join("/");
    if (leaving.has(part)) return { kind: "missing" };
    let info;
    try {
      info = await lstat(join(out, part));
    } catch (err) {
      if (errorCode(err) === "ENOENT") return { kind: "missing" };
      throw err;
    }
    if (info.isSymbolicLink()) return { kind: "blocked", reason: `${part} is a symlink` };
    if (i < parts.length) {
      if (!info.isDirectory()) return { kind: "blocked", reason: `${part} is not a directory` };
    } else if (info.isDirectory()) {
      const entries = await readdir(join(out, part), { recursive: true, withFileTypes: true });
      const stays = entries.some((e) => !e.isDirectory() && !leaving.has(posix.join(part, posix.relative(posix.join(out, part), posix.join(e.parentPath, e.name)))));
      return stays || entries.length === 0 ? { kind: "blocked", reason: `${part} is a directory` } : { kind: "missing" };
    } else if (!info.isFile()) return { kind: "blocked", reason: `${part} is not a file` };
    else return { kind: "file", hash: hash(await readFile(join(out, path))), executable: (info.mode & 0o100) !== 0, id: `${info.dev}:${info.ino}` };
  }
  return { kind: "missing" };
}

/** Deletes a file, and the directories this leaves empty up to .claude/agents or .claude/skills. */
async function deleteFile(out: string, path: string): Promise<void> {
  await unlink(join(out, path));
  for (let dir = posix.dirname(path); isOwnPath(dir); dir = posix.dirname(dir)) {
    try {
      await rmdir(join(out, dir));
    } catch (err) {
      if (["ENOTEMPTY", "EEXIST"].includes(errorCode(err) ?? "")) return;
      throw err;
    }
  }
}

/**
 * Brings the repository in line with `files`: creates and updates them, and
 * deletes files an earlier run wrote that are no longer produced. A file that
 * ofs-kit did not write, or that was edited since, is a conflict: then nothing at all
 * is written, unless `force` is set. `dryRun` only plans.
 */
export async function writeFiles(out: string, files: OutputFile[], options: { force?: boolean; dryRun?: boolean }): Promise<WritePlan> {
  const manifestState = await inspect(out, MANIFEST);
  if (manifestState.kind === "blocked") return { changes: [], conflicts: [{ path: MANIFEST, reason: manifestState.reason, forceable: false }] };
  const owned = await readManifest(out);

  const changes: FileChange[] = [];
  const conflicts: FileConflict[] = [];
  const conflict = (path: string, reason: string, action: FileChange["action"]) => {
    if (options.force) changes.push({ path, action });
    else conflicts.push({ path, reason, forceable: true });
  };

  // Files no longer produced. On a file system that ignores case, a path that only changed
  // case is still the same file: it changes hands instead of being deleted.
  const produced = new Set(files.map((f) => f.path));
  const ids = new Map<string, string>();
  for (const path of produced) {
    const now = await inspect(out, path);
    if (now.kind === "file") ids.set(now.id, path);
  }
  const leaving = new Set<string>();
  for (const [path, hashes] of [...owned]) {
    if (produced.has(path)) continue;
    const now = await inspect(out, path);
    if (now.kind !== "file") {
      if (now.kind === "blocked" && now.reason.endsWith("symlink")) conflicts.push({ path, reason: now.reason, forceable: false });
      continue;
    }
    const alias = ids.get(now.id);
    if (alias !== undefined) {
      owned.set(alias, [...(owned.get(alias) ?? []), ...hashes]);
      continue;
    }
    if (hashes.includes(now.hash)) changes.push({ path, action: "delete" });
    else conflict(path, "is no longer produced, but was edited since ofs-kit wrote it", "delete");
    if (hashes.includes(now.hash) || options.force) leaving.add(path);
  }

  const record: Record<string, string> = {};
  for (const file of files) {
    const { path } = file;
    const wanted = hash(file.content);
    const now = await inspect(out, path, leaving);
    if (now.kind === "blocked") {
      conflicts.push({ path, reason: now.reason, forceable: false });
      continue;
    }
    const same = now.kind === "file" && now.hash === wanted;
    if (same && !owned.has(path)) {
      changes.push({ path, action: "unchanged" }); // someone else's file: leave it out of the record
      continue;
    }
    record[path] = wanted;
    if (now.kind === "missing") changes.push({ path, action: "create" });
    else if (same) changes.push({ path, action: now.executable === file.executable ? "unchanged" : "update" });
    else if (!owned.has(path)) conflict(path, "exists and was not written by ofs-kit", "update");
    else if (!owned.get(path)!.includes(now.hash)) conflict(path, "was edited since ofs-kit wrote it", "update");
    else changes.push({ path, action: "update" });
  }
  if (conflicts.length > 0 || options.dryRun) return { changes, conflicts };

  const work = changes.filter((c) => c.action !== "unchanged").sort((a, b) => Number(b.action === "delete") - Number(a.action === "delete"));
  const contents = new Map(files.map((f) => [f.path, f]));
  let done = 0;
  try {
    // First record what is about to be written, so that an interrupted run is still recognized as ofs-kit's.
    if (work.length > 0) await writeManifest(out, Object.fromEntries([...owned].map(([path, hashes]) => [path, hashes[0]!])), record);
    for (const { path, action } of work) {
      if (action === "delete") await deleteFile(out, path);
      else {
        const file = contents.get(path)!;
        await mkdir(dirname(join(out, path)), { recursive: true });
        await replaceFile(join(out, path), file.content, file.executable ? 0o755 : 0o644);
      }
      done++;
    }
    await writeManifest(out, record);
  } catch (err) {
    throw new Error(`${err instanceof Error ? err.message : String(err)}. ${done} of ${work.length} changes were made; fix this and compile again to finish`);
  }
  return { changes, conflicts };
}
