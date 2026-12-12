import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { compareStrings, diag, type Diagnostic } from "./diagnostics.js";
import { decodeUtf8, normalizeText, parseMarkdownFile, parseYamlFile, type ParsedFile } from "./source.js";

export interface BenchmarkSuiteFiles {
  /** suite.yaml, when present. */
  suite?: ParsedFile;
  /** tasks/<task-slug>.yaml by task slug. */
  tasks: Map<string, ParsedFile>;
}

/** A factory directory as read from disk: parsed files keyed by their path-derived identity. */
export interface RawFactory {
  /** Absolute path of the factory root. */
  root: string;
  /** Every regular file in the tree (symlinks excluded), relative and `/`-separated. */
  files: Set<string>;
  factory?: ParsedFile;
  workers: Map<string, ParsedFile>;
  automations: Map<string, ParsedFile>;
  runners: Map<string, ParsedFile>;
  webhooks: Map<string, ParsedFile>;
  /** By slug (the directory name). */
  scorers: Map<string, ParsedFile>;
  /** By suite slug (the directory name). */
  benchmarks: Map<string, BenchmarkSuiteFiles>;
}

export interface LoadResult {
  factory: RawFactory;
  diagnostics: Diagnostic[];
}

/** Directories never descended into. */
const SKIP_DIRS = new Set([".git", "node_modules"]);

const RESOURCE_DIRS: Record<string, string> = {
  workers: "worker.md",
  automations: "automation.md",
  scorers: "scorer.md",
  benchmarks: "suite.yaml",
};

function errorReason(err: unknown): string {
  return (err as NodeJS.ErrnoException).code ?? (err instanceof Error ? err.message : String(err));
}

async function walk(root: string, rel: string, files: Set<string>, dirs: Set<string>, diagnostics: Diagnostic[]) {
  let entries;
  try {
    entries = await readdir(join(root, rel), { withFileTypes: true });
  } catch (err) {
    if (rel === "") throw err;
    dirs.delete(rel); // its contents are unknown, so no "missing manifest" warning either
    diagnostics.push(diag("OFS-2-unreadable", `Cannot read directory ${rel}/: ${errorReason(err)}`, { file: `${rel}/` }));
    return;
  }
  entries.sort((a, b) => compareStrings(a.name, b.name));
  for (const entry of entries) {
    const path = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      diagnostics.push(diag("OFS-2-symlink", `Symlink ${path} is not followed`, { file: path }));
    } else if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      dirs.add(path);
      await walk(root, path, files, dirs, diagnostics);
    } else if (entry.isFile()) {
      files.add(path);
    }
  }
}

/**
 * Reads a factory directory. Never throws for problems in the factory itself;
 * those come back as diagnostics. Throws only if `root` is not a readable directory.
 */
export async function loadFactory(root: string): Promise<LoadResult> {
  const info = await stat(root);
  if (!info.isDirectory()) throw new Error(`${root} is not a directory`);

  const diagnostics: Diagnostic[] = [];
  const files = new Set<string>();
  const dirs = new Set<string>();
  await walk(root, "", files, dirs, diagnostics);

  const factory: RawFactory = {
    root,
    files,
    workers: new Map(),
    automations: new Map(),
    runners: new Map(),
    webhooks: new Map(),
    scorers: new Map(),
    benchmarks: new Map(),
  };

  const read = async (path: string, kind: "yaml" | "md"): Promise<ParsedFile> => {
    let bytes: Uint8Array;
    try {
      bytes = await readFile(join(root, path));
    } catch (err) {
      diagnostics.push(diag("OFS-2-unreadable", `Cannot read file: ${errorReason(err)}`, { file: path }));
      return { file: path, data: undefined, lineOffset: 0 };
    }
    const text = decodeUtf8(bytes);
    if (text === undefined) {
      diagnostics.push(diag("OFS-3-encoding", "File is not valid UTF-8", { file: path }));
      return { file: path, data: undefined, lineOffset: 0 };
    }
    const normalized = normalizeText(text);
    return kind === "yaml" ? parseYamlFile(path, normalized, diagnostics) : parseMarkdownFile(path, normalized, diagnostics);
  };

  const suite = (slug: string) => {
    let s = factory.benchmarks.get(slug);
    if (!s) factory.benchmarks.set(slug, (s = { tasks: new Map() }));
    return s;
  };

  for (const path of files) {
    let m: RegExpExecArray | null;
    if (path === "factory.yaml") factory.factory = await read(path, "yaml");
    else if ((m = /^workers\/([^/]+)\/worker\.md$/.exec(path))) factory.workers.set(m[1]!, await read(path, "md"));
    else if ((m = /^automations\/([^/]+)\/automation\.md$/.exec(path))) factory.automations.set(m[1]!, await read(path, "md"));
    else if ((m = /^runners\/([^/]+)\.yaml$/.exec(path))) factory.runners.set(m[1]!, await read(path, "yaml"));
    else if ((m = /^webhooks\/([^/]+)\.yaml$/.exec(path))) factory.webhooks.set(m[1]!, await read(path, "yaml"));
    else if ((m = /^scorers\/([^/]+)\/scorer\.md$/.exec(path))) factory.scorers.set(m[1]!, await read(path, "md"));
    else if ((m = /^benchmarks\/([^/]+)\/suite\.yaml$/.exec(path))) suite(m[1]!).suite = await read(path, "yaml");
    else if ((m = /^benchmarks\/([^/]+)\/tasks\/([^/]+)\.yaml$/.exec(path))) suite(m[1]!).tasks.set(m[2]!, await read(path, "yaml"));
  }

  if (!factory.factory) {
    diagnostics.push(diag("OFS-2-missing-factory", "No factory.yaml found at the factory root", {}));
  }

  for (const [dir, manifest] of Object.entries(RESOURCE_DIRS)) {
    for (const d of dirs) {
      const m = new RegExp(`^${dir}/([^/]+)$`).exec(d);
      if (m && !files.has(`${d}/${manifest}`)) {
        diagnostics.push(diag("OFS-2-missing-manifest", `${d}/ has no ${manifest} and is ignored`, { file: `${d}/` }));
      }
    }
  }

  return { factory, diagnostics };
}
