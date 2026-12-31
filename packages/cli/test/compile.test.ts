import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { runCompile, type CompileOptions } from "../src/index.js";

const FIXTURES = join(import.meta.dirname, "../../core/test/fixtures");
const FOREMAN = ".claude/agents/foreman.md";
const SKILL = ".claude/skills/style/SKILL.md";
const MANIFEST = ".claude/ofs-kit.json";

let dir: string;
let factory: string;
let repo: string;

const put = (root: string, path: string, content: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};
const read = (path: string) => readFileSync(join(repo, path), "utf8");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-kit-"));
  factory = join(dir, "factory");
  repo = join(dir, "repo");
  mkdirSync(repo);
  cpSync(join(FIXTURES, "valid-minimal"), factory, { recursive: true });
  put(factory, "skills/style/SKILL.md", "---\nname: style\n---\nWrite plainly.\n");
  put(factory, "skills/style/run.sh", "#!/bin/sh\n");
  chmodSync(join(factory, "skills/style/run.sh"), 0o755);
});

async function run(options: Partial<CompileOptions> = {}, from = factory) {
  let output = "";
  let errors = "";
  const code = await runCompile(from, { out: repo, ...options }, (s) => (output += s), (s) => (errors += s));
  return { code, output, errors };
}

describe("ofs-kit compile", () => {
  it("writes agents, skills and a manifest, and says how to start the factory", async () => {
    const { code, output } = await run();
    expect(code).toBe(0);
    expect(read(FOREMAN)).toContain("You are the foreman.");
    expect(statSync(join(repo, ".claude/skills/style/run.sh")).mode & 0o111).not.toBe(0);
    expect(Object.keys((JSON.parse(read(MANIFEST)) as { files: object }).files).sort()).toEqual([FOREMAN, SKILL, ".claude/skills/style/run.sh"].sort());
    expect(output).toContain(`create ${FOREMAN}\n`);
    expect(output).toMatch(/claude --agent foreman\n$/);
  });

  it("changes nothing on a second run", async () => {
    await run();
    const manifest = read(MANIFEST);
    const { code, output } = await run();
    expect(code).toBe(0);
    expect(output).toMatch(/^3 files unchanged\n/);
    expect(read(MANIFEST)).toBe(manifest);
  });

  it("updates changed files and deletes files the factory no longer produces", async () => {
    await run();
    put(repo, ".claude/skills/mine/SKILL.md", "Mine.\n");
    rmSync(join(factory, "skills"), { recursive: true });
    put(factory, "workers/foreman/worker.md", "---\nworkerRole: foreman\n---\nYou are new.\n");
    const { code } = await run();
    expect(code).toBe(0);
    expect(read(FOREMAN)).toContain("You are new.");
    expect(readdirSync(join(repo, ".claude/skills"))).toEqual(["mine"]);
  });

  it("does not touch files it did not write, and writes nothing at all then", async () => {
    put(repo, FOREMAN, "hand-written\n");
    const { code, errors } = await run();
    expect(code).toBe(1);
    expect(errors).toContain(`${FOREMAN}: exists and was not written by ofs-kit\n`);
    expect(read(FOREMAN)).toBe("hand-written\n");
    expect(existsSync(join(repo, SKILL))).toBe(false);
    expect(existsSync(join(repo, MANIFEST))).toBe(false);
  });

  it("does not overwrite or delete files edited since it wrote them", async () => {
    await run();
    put(repo, FOREMAN, "edited\n");
    put(repo, SKILL, "edited\n");
    rmSync(join(factory, "skills"), { recursive: true });
    const { code, errors } = await run();
    expect(code).toBe(1);
    expect(errors).toContain(`${FOREMAN}: was edited since`);
    expect(errors).toContain(`${SKILL}: is no longer produced, but was edited`);
    expect(read(SKILL)).toBe("edited\n");
    expect(existsSync(join(repo, ".claude/skills/style/run.sh"))).toBe(true);
  });

  it("replaces them with --force", async () => {
    put(repo, FOREMAN, "hand-written\n");
    expect((await run({ force: true })).code).toBe(0);
    expect(read(FOREMAN)).toContain("You are the foreman.");
    put(repo, SKILL, "edited\n");
    rmSync(join(factory, "skills"), { recursive: true });
    expect((await run({ force: true })).code).toBe(0);
    expect(existsSync(join(repo, ".claude/skills/style"))).toBe(false);
  });

  it("never writes through a symlink, not even with --force", async () => {
    const elsewhere = join(dir, "elsewhere");
    mkdirSync(elsewhere);
    mkdirSync(join(repo, ".claude"));
    symlinkSync(elsewhere, join(repo, ".claude/agents"));
    const { code, errors } = await run({ force: true });
    expect(code).toBe(1);
    expect(errors).toContain(".claude/agents is a symlink");
    expect(errors).not.toContain("Use --force");
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it("ignores manifest entries outside the directories it writes", async () => {
    await run();
    put(dir, "outside.txt", "x");
    put(repo, "README.md", "x");
    const hash = "2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881"; // sha256 of "x"
    const manifest = JSON.parse(read(MANIFEST)) as { files: Record<string, string> };
    for (const p of ["../outside.txt", ".claude/skills/../../README.md", "README.md"]) manifest.files[p] = hash;
    put(repo, MANIFEST, JSON.stringify(manifest));
    expect((await run()).code).toBe(0);
    expect(existsSync(join(dir, "outside.txt"))).toBe(true);
    expect(existsSync(join(repo, "README.md"))).toBe(true);
  });

  it("refuses a damaged manifest", async () => {
    for (const content of ["{", "null", "[]", '{"files": 1}']) {
      put(repo, MANIFEST, content);
      const { code, errors } = await run();
      expect(code).toBe(2);
      expect(errors).toContain("is damaged");
    }
    expect(existsSync(join(repo, FOREMAN))).toBe(false);
  });

  it("writes nothing with --dry-run", async () => {
    const { code, output } = await run({ dryRun: true });
    expect(code).toBe(0);
    expect(output).toContain(`create ${FOREMAN}\n`);
    expect(output).toContain("nothing was written");
    expect(readdirSync(repo)).toEqual([]);
  });

  it("does not compile an invalid factory", async () => {
    const { code, errors } = await run({}, join(FIXTURES, "5.2-foreman-count-two"));
    expect(code).toBe(1);
    expect(errors).toContain("OFS-5.2-foreman-count");
    expect(readdirSync(repo)).toEqual([]);
  });

  it("exits 2 when a directory is missing", async () => {
    expect((await run({ out: join(dir, "nope") })).code).toBe(2);
    expect((await run({}, join(dir, "nope"))).code).toBe(2);
  });

  it("prints one JSON document with --json, whatever happens", async () => {
    const ok = JSON.parse((await run({ json: true })).output) as { compiled: boolean; run: string; changes: object[]; report: object[] };
    expect(ok).toMatchObject({ compiled: true, run: "claude --agent foreman" });
    expect(ok.changes).toContainEqual({ path: FOREMAN, action: "create" });
    expect(ok.report.length).toBeGreaterThan(0);
    put(repo, FOREMAN, "edited\n");
    expect(JSON.parse((await run({ json: true })).output)).toMatchObject({ compiled: false, conflicts: [{ path: FOREMAN, forceable: true }] });
    expect(JSON.parse((await run({ json: true }, join(FIXTURES, "5.2-foreman-count-two"))).output)).toMatchObject({ compiled: false, diagnostics: [{}, {}] });
    expect(JSON.parse((await run({ json: true, out: join(dir, "nope") })).output)).toMatchObject({ compiled: false, error: expect.stringContaining("ENOENT") as string });
  });
});
