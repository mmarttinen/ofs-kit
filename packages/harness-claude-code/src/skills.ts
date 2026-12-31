import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { ResolvedFactory, ResolvedWorker } from "@ofs-kit/core";
import { isMap, parseDocument, type Document } from "yaml";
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

interface SkillText {
  /** The frontmatter; undefined when there is none, or it is not a YAML mapping. */
  meta: Document | undefined;
  /** What follows the frontmatter, or everything when `meta` is undefined. */
  body: string;
  /** True when there is frontmatter that does not parse. */
  broken: boolean;
}

function parseSkill(content: Uint8Array): SkillText {
  const text = Buffer.from(content).toString("utf8").replace(/^\uFEFF/, "");
  const m = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(text);
  if (!m || m.index !== 0) return { meta: undefined, body: text, broken: false };
  const meta = parseDocument(m[1]!);
  const ok = meta.errors.length === 0 && (meta.contents === null || isMap(meta.contents));
  return ok ? { meta, body: text.slice(m[0].length), broken: false } : { meta: undefined, body: text, broken: true };
}

/** Gives a skill another frontmatter `name`, which is the name Claude Code shows. */
function renameSkill({ meta, body }: SkillText, name: string): string {
  if (!meta) return `---\nname: ${JSON.stringify(name)}\n---\n${body}`;
  meta.set("name", name);
  return `---\n${meta.toString({ lineWidth: 0 })}---${body}`;
}

/**
 * Installs every skill under `.claude/skills/`. Claude Code has one flat set
 * of skills for all agents, so a worker's skill keeps its name when that name
 * is free, and is prefixed with the worker's name when it is not.
 */
export async function planSkills(factory: ResolvedFactory, factoryFiles: ReadonlySet<string>, agents: ReadonlyMap<string, string>, report: FidelityReport): Promise<SkillPlan> {
  // Factory-wide skills first, so they keep their names. A skill that every worker hides
  // behind its own is seen by nobody, and is left out.
  const skills = new Map<string, { name: string; worker?: ResolvedWorker }>();
  for (const scope of ["factory", "worker"] as const) {
    for (const worker of factory.workers.values()) {
      for (const s of worker.skills) if (s.scope === scope) skills.set(s.dir, { name: s.name, ...(scope === "worker" ? { worker } : {}) });
    }
  }

  const taken = new Set<string>();
  const copied = new Set<string>();
  const names = new Map<string, string>();
  const files: OutputFile[] = [];
  for (const [dir, { name, worker }] of skills) {
    const flat = name.replaceAll("/", "-");
    const installed = claimName(taken, worker && taken.has(flat.toLowerCase()) ? `${agents.get(worker.name)!}-${flat}` : flat);
    names.set(dir, installed);
    if (worker) {
      report.add("approximate", "skills", `The skill ${name} belongs to one worker, but Claude Code shows it (as ${installed}) to all of them.`, worker.name);
      if (skills.has(`skills/${name}`)) report.add("approximate", "skills", `The worker's own skill ${name} replaces the factory's, but the worker still sees both. It is told to use its own.`, worker.name);
    } else if (installed !== name) {
      report.add("approximate", "skills", `The skill ${name} is installed as ${installed}, and workers are told so.`);
    }
    if (name.includes("/")) report.add("approximate", "skills", `The nested skill ${name} moves to the top level, so links from it to files outside its own directory no longer work.`);

    for (const file of [...factoryFiles].filter((f) => f.startsWith(`${dir}/`)).sort()) {
      copied.add(file);
      const source = join(factory.root, file);
      let content: Uint8Array = await readFile(source);
      const rel = file.slice(dir.length + 1);
      if (rel === "SKILL.md") {
        const skill = parseSkill(content);
        if (skill.broken) report.add("dropped", "skills", `The frontmatter of ${file} is not a YAML mapping, so Claude Code does not see the skill's description.`);
        // Directory names are unique here, declared names may not be, so the directory's wins.
        const declared: unknown = skill.meta?.get("name");
        if (installed === name && typeof declared === "string" && declared !== name) {
          report.add("approximate", "skills", `The skill in ${dir} calls itself ${declared}, but is installed under its directory's name, ${installed}.`);
        }
        if (installed !== name || (declared !== undefined && declared !== installed)) content = Buffer.from(renameSkill(skill, installed));
      }
      files.push({ path: `.claude/skills/${installed}/${rel}`, content, executable: ((await stat(source)).mode & 0o100) !== 0 });
    }
  }
  const left = [...factoryFiles].filter((f) => /^(workers\/[^/]+\/)?skills\//.test(f) && !copied.has(f)).sort();
  if (left.length > 0) report.add("dropped", "skills", `Not copied, because they belong to no skill that a worker sees: ${left.join(", ")}.`);
  return { files, names };
}
