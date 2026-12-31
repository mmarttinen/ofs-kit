import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { validateFactory } from "@ofs-kit/core";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { compileFactory, type CompileResult } from "../src/index.js";

const here = import.meta.dirname;
const EXAMPLES = join(here, "../../../examples");

async function compile(root: string): Promise<CompileResult> {
  const result = await validateFactory(root);
  if (!result.valid) throw new Error(JSON.stringify(result.diagnostics));
  return compileFactory(result);
}

/** Compiles a factory given as path → content. */
async function compileFiles(files: Record<string, string>): Promise<CompileResult> {
  const root = mkdtempSync(join(tmpdir(), "ofs-kit-"));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return compile(root);
}

const text = (r: CompileResult, path: string) => Buffer.from(r.files.find((f) => f.path === path)!.content).toString("utf8");
const meta = (r: CompileResult, agent: string) => parse(text(r, `.claude/agents/${agent}.md`).split("---\n")[1]!) as Record<string, unknown>;

const FACTORY = 'schemaVersion: "0.1"\nname: t\nrepositories: []\nworkerDefaults:\n  model: m\n';
const FOREMAN = { "workers/foreman/worker.md": "---\nworkerRole: foreman\n---\nHi.\n" };

/**
 * Golden output: test/golden/<case>/ holds exactly the files a factory compiles to,
 * and report.json. `.claude` is stored as `dot-claude`, so that Claude Code does not
 * load these agents and skills when it works in this repository. After an intended
 * change, run `pnpm vitest run -u` and review the diff; delete files no longer produced.
 */
describe("golden output", () => {
  const cases: Record<string, string> = {
    "issue-to-pr": join(EXAMPLES, "issue-to-pr"),
    lossy: join(here, "fixtures/lossy"),
    nested: join(here, "fixtures/nested"),
  };
  for (const [name, root] of Object.entries(cases)) {
    it(name, async () => {
      const golden = join(here, "golden", name);
      const result = await compile(root);
      const paths = ["report.json"];
      for (const f of result.files) {
        const path = f.path.replace(/^\.claude\//, "dot-claude/");
        paths.push(path);
        await expect(Buffer.from(f.content).toString("utf8")).toMatchFileSnapshot(join(golden, path));
      }
      await expect(`${JSON.stringify({ foreman: result.foreman, report: result.report }, null, 2)}\n`).toMatchFileSnapshot(join(golden, "report.json"));
      // The snapshots catch missing and changed files; this catches files no longer produced.
      const stored = existsSync(golden) ? readdirSync(golden, { recursive: true, encoding: "utf8" }) : [];
      expect(stored.filter((p) => statSync(join(golden, p)).isFile() && !paths.includes(p))).toEqual([]);
    });
  }
});

describe("compileFactory", () => {
  it("keeps the executable bit of skill scripts", async () => {
    const { files } = await compile(join(here, "fixtures/lossy"));
    expect(files.filter((f) => f.executable).map((f) => f.path)).toEqual([".claude/skills/group-lint/scripts/lint.sh"]);
  });

  it("copies binary skill files unchanged", async () => {
    const root = mkdtempSync(join(tmpdir(), "ofs-kit-"));
    const bytes = Buffer.from([0xff, 0x00, 0xfe, 0x0d, 0x0a]);
    for (const [path, content] of Object.entries({ "factory.yaml": FACTORY, ...FOREMAN, "skills/a/SKILL.md": "Hi.\n", "skills/a/data.bin": bytes })) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    const { files } = await compile(root);
    expect(Buffer.from(files.find((f) => f.path.endsWith("data.bin"))!.content).equals(bytes)).toBe(true);
  });

  it("gives colliding skills distinct names, in the frontmatter too", async () => {
    const r = await compileFiles({
      "factory.yaml": FACTORY,
      ...FOREMAN,
      "skills/a-b/SKILL.md": "---\nname: a-b\n---\nflat\n",
      "skills/a/b/SKILL.md": "---\nname: a/b\n---\nnested\n",
      "workers/foreman/skills/a-b/SKILL.md": "own, no frontmatter\n",
      "workers/other/worker.md": "---\n---\nHi.\n",
    });
    const skills = r.files.filter((f) => f.path.startsWith(".claude/skills/")).map((f) => [f.path.split("/")[2], text(r, f.path)]);
    expect(Object.fromEntries(skills)).toEqual({
      "a-b": "---\nname: a/b\n---\nnested\n".replace("a/b", "a-b"),
      "a-b-2": "---\nname: a-b-2\n---\nflat\n",
      "foreman-a-b": '---\nname: "foreman-a-b"\n---\nown, no frontmatter\n',
    });
  });

  it("renames workers whose names Claude Code does not accept", async () => {
    const r = await compileFiles({
      "factory.yaml": FACTORY,
      ...FOREMAN,
      "workers/a:b/worker.md": "---\n---\nHi.\n",
      "workers/a-b/worker.md": "---\n---\nHi.\n",
    });
    expect(r.files.map((f) => f.path)).toEqual([".claude/agents/a-b-2.md", ".claude/agents/a-b.md", ".claude/agents/foreman.md"]);
    expect(meta(r, "a-b-2").name).toBe("a-b-2");
    expect(text(r, ".claude/agents/foreman.md")).toContain("- `a-b-2`: ");
    expect(r.report).toContainEqual(expect.objectContaining({ level: "approximate", setting: "worker name", workers: ["a:b"] }));
  });

  it("does not withhold a server when that would withhold the worker's own", async () => {
    const server = (name: string) => `mcpServers:\n  ${name}:\n    command: x\n`;
    const r = await compileFiles({
      "factory.yaml": FACTORY,
      ...FOREMAN,
      "workers/a/worker.md": `---\n${server("reports")}---\nHi.\n`,
      "workers/b/worker.md": `---\n${server("reports__v2")}---\nHi.\n`,
    });
    expect(meta(r, "a").disallowedTools).toEqual(["Agent", "mcp__reports__v2"]);
    expect(meta(r, "b").disallowedTools).toEqual(["Agent"]);
    expect(r.report).toContainEqual(expect.objectContaining({ setting: "mcpServers", workers: ["b"], message: expect.stringContaining("cannot be withheld") as string }));
  });
});
