import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ResolvedFactory, ResolvedWorker } from "@ofs-kit/core";
import { parseDocument } from "yaml";
import { claimName } from "./names.js";
import type { FidelityReport } from "./report.js";

export interface OutputFile {
  /** Relative to the target repository, `/`-separated. */
  path: string;
  content: Uint8Array;
  executable: boolean;
}

export interface SkillPlan {
  files: OutputFile[];
  /** Skill directory in the factory → the name it is installed under. */
  names: Map<string, string>;
}

/** Sets the frontmatter `name`, which Claude Code uses over the directory's. */
function renameSkill(text: string, name: string): string {
  const m = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*$/m.exec(text);
  if (!m || m.index !== 0) return `---\nname: ${JSON.stringify(name)}\n---\n${text}`;
  const doc = parseDocument(m[1]!);
  if (doc.errors.length > 0) return text;
  doc.set("name", name);
  return `---\n${doc.toString({ lineWidth: 0 })}---${text.slice(m[0].length)}`;
}

/**
 * Installs every skill under `.claude/skills/`. Claude Code has one flat set
 * of skills for all agents, so a worker's skill keeps its name when that name
 * is free, and is prefixed with the worker's name when it is not.
 */
export async function planSkills(factory: ResolvedFactory, factoryFiles: ReadonlySet<string>, report: FidelityReport): Promise<SkillPlan> {
  // Every skill directory once; factory-wide ones first, so they keep their names. A skill
  // that every worker hides behind its own is seen by nobody, and is left out.
  const skills = new Map<string, { name: string; worker?: ResolvedWorker }>();
  for (const scope of ["factory", "worker"] as const) {
    for (const worker of factory.workers.values()) {
      for (const s of worker.skills) if (s.scope === scope) skills.set(s.dir, { name: s.name, ...(scope === "worker" ? { worker } : {}) });
    }
  }

  const taken = new Set<string>();
  const names = new Map<string, string>();
  const files: OutputFile[] = [];
  for (const [dir, { name, worker }] of skills) {
    const flat = name.replaceAll("/", "-");
    const installed = claimName(taken, worker && taken.has(flat.toLowerCase()) ? `${worker.name}-${flat}` : flat);
    names.set(dir, installed);
    if (worker) report.add("approximate", "skills", `The skill ${name} belongs to one worker, but Claude Code shows it (as ${installed}) to all of them.`, worker.name);

    for (const file of [...factoryFiles].filter((f) => f.startsWith(`${dir}/`)).sort()) {
      const source = join(factory.root, file);
      let content: Uint8Array = await readFile(source);
      const rel = file.slice(dir.length + 1);
      if (rel === "SKILL.md" && installed !== name) content = Buffer.from(renameSkill(Buffer.from(content).toString("utf8"), installed));
      files.push({ path: `.claude/skills/${installed}/${rel}`, content, executable: ((await stat(source)).mode & 0o100) !== 0 });
    }
  }
  return { files, names };
}
