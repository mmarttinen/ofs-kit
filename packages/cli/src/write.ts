import { createHash } from "node:crypto";
import { chmod, lstat, mkdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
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

/** Records which files ofs-kit wrote, so it never touches any other. */
export const MANIFEST = ".claude/ofs-kit.json";

const hash = (content: Uint8Array) => createHash("sha256").update(content).digest("hex");

/** Manifest paths come from the repository, so only plain paths where ofs-kit writes are acted on. */
const isOwnPath = (path: string) => /^\.claude\/(agents|skills)\/./.test(path) && posix.normalize(path) === path;

async function readManifest(out: string): Promise<Map<string, string>> {
  let text: string;
  try {
    text = await readFile(join(out, MANIFEST), "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return new Map();
    throw err;
  }
  let files: unknown;
  try {
    files = (JSON.parse(text) as { files?: unknown } | null)?.files;
  } catch {
    // handled below, like any other unusable manifest
  }
  if (typeof files !== "object" || files === null || Array.isArray(files)) throw new Error(`${MANIFEST} is damaged; restore it, or delete it and use --force`);
  return new Map(Object.entries(files).filter((e): e is [string, string] => typeof e[1] === "string" && isOwnPath(e[0])));
}

type Current = { kind: "missing" } | { kind: "file"; content: Uint8Array; executable: boolean } | { kind: "blocked"; reason: string };

/** What is at `path` now. Never looks through a symlink: it could lead out of the repository. */
async function inspect(out: string, path: string): Promise<Current> {
  const parts = path.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const part = parts.slice(0, i).join("/");
    let info;
    try {
      info = await lstat(join(out, part));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
      throw err;
    }
    if (info.isSymbolicLink()) return { kind: "blocked", reason: `${part} is a symlink` };
    if (i < parts.length) {
      if (!info.isDirectory()) return { kind: "blocked", reason: `${part} is not a directory` };
    } else if (!info.isFile()) return { kind: "blocked", reason: `${part} is not a file` };
    else return { kind: "file", content: await readFile(join(out, path)), executable: (info.mode & 0o100) !== 0 };
  }
  return { kind: "missing" };
}

/**
 * Brings the repository in line with `files`: creates and updates them, and
 * deletes files an earlier run wrote that are no longer produced. If a file was not
 * written by ofs-kit, or was edited since, it is a conflict and nothing at all
 * is written, unless `force` is set. `dryRun` only plans.
 */
export async function writeFiles(out: string, files: OutputFile[], options: { force?: boolean; dryRun?: boolean }): Promise<WritePlan> {
  const manifestState = await inspect(out, MANIFEST);
  if (manifestState.kind === "blocked") return { changes: [], conflicts: [{ path: MANIFEST, reason: manifestState.reason, forceable: false }] };
  const manifest = await readManifest(out);

  const changes: FileChange[] = [];
  const conflicts: FileConflict[] = [];
  const conflict = (path: string, reason: string, action: FileChange["action"]) => {
    if (options.force) changes.push({ path, action });
    else conflicts.push({ path, reason, forceable: true });
  };

  for (const file of files) {
    const { path } = file;
    const now = await inspect(out, path);
    if (now.kind === "blocked") conflicts.push({ path, reason: now.reason, forceable: false });
    else if (now.kind === "missing") changes.push({ path, action: "create" });
    else if (hash(now.content) === hash(file.content)) changes.push({ path, action: now.executable === file.executable ? "unchanged" : "update" });
    else if (!manifest.has(path)) conflict(path, "exists and was not written by ofs-kit", "update");
    else if (manifest.get(path) !== hash(now.content)) conflict(path, "was edited since ofs-kit wrote it", "update");
    else changes.push({ path, action: "update" });
  }
  const produced = new Set(files.map((f) => f.path));
  for (const [path, written] of manifest) {
    if (produced.has(path)) continue;
    const now = await inspect(out, path);
    if (now.kind === "blocked") conflicts.push({ path, reason: now.reason, forceable: false });
    else if (now.kind === "file") {
      if (hash(now.content) === written) changes.push({ path, action: "delete" });
      else conflict(path, "is no longer produced, but was edited since ofs-kit wrote it", "delete");
    }
  }
  if (conflicts.length > 0 || options.dryRun) return { changes, conflicts };

  const contents = new Map(files.map((f) => [f.path, f]));
  for (const { path, action } of changes) {
    const target = join(out, path);
    if (action === "delete") {
      await unlink(target);
      // Remove directories this leaves empty, but not .claude/agents or .claude/skills.
      for (let dir = posix.dirname(path); isOwnPath(dir); dir = posix.dirname(dir)) {
        try {
          await rmdir(join(out, dir));
        } catch {
          break; // not empty
        }
      }
    } else if (action !== "unchanged") {
      const file = contents.get(path)!;
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.content);
      await chmod(target, file.executable ? 0o755 : 0o644);
    }
  }
  await mkdir(join(out, dirname(MANIFEST)), { recursive: true });
  const record = {
    comment: "Files written by `ofs-kit compile`, with their SHA-256. Commit this file, so later runs know which files they may replace.",
    files: Object.fromEntries(files.map((f) => [f.path, hash(f.content)])),
  };
  await writeFile(join(out, MANIFEST), `${JSON.stringify(record, null, 2)}\n`);
  return { changes, conflicts };
}
