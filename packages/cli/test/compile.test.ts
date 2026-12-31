import { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createProgram, runCompile, type CompileOptions } from "../src/index.js";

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
    for (const link of [".claude", ".claude/agents", FOREMAN, MANIFEST]) {
      rmSync(repo, { recursive: true });
      rmSync(elsewhere, { recursive: true, force: true });
      mkdirSync(dirname(join(repo, link)), { recursive: true });
      const isFile = link.includes(".", 1);
      if (isFile) writeFileSync(elsewhere, "{}");
      else mkdirSync(elsewhere);
      symlinkSync(elsewhere, join(repo, link));
      const { code, errors } = await run({ force: true });
      expect(code).toBe(1);
      expect(errors).toContain(`${link} is a symlink`);
      expect(errors).not.toContain("Use --force");
      if (isFile) expect(readFileSync(elsewhere, "utf8")).toBe("{}");
      else expect(readdirSync(elsewhere)).toEqual([]);
      expect(existsSync(join(repo, SKILL))).toBe(false);
    }
  });

  it("never deletes through a symlink", async () => {
    await run();
    const elsewhere = join(dir, "elsewhere.md");
    cpSync(join(repo, SKILL), elsewhere);
    rmSync(join(repo, SKILL));
    symlinkSync(elsewhere, join(repo, SKILL));
    rmSync(join(factory, "skills"), { recursive: true });
    expect((await run({ force: true })).code).toBe(1);
    expect(existsSync(elsewhere)).toBe(true);
  });

  it("leaves an identical file it did not write to its owner", async () => {
    cpSync(join(factory, "skills/style/SKILL.md"), join(repo, SKILL), { recursive: true });
    expect((await run()).code).toBe(0);
    rmSync(join(factory, "skills"), { recursive: true });
    expect((await run()).code).toBe(0);
    expect(existsSync(join(repo, SKILL))).toBe(true);
    expect(existsSync(join(repo, ".claude/skills/style/run.sh"))).toBe(false);
  });

  it("finishes the job after a run that failed half way", async () => {
    await run();
    // A directory where the temporary file goes makes the write fail, for root too.
    const obstacle = join(repo, `${SKILL}.ofs-kit-tmp`);
    mkdirSync(obstacle);
    put(factory, "workers/foreman/worker.md", "---\nworkerRole: foreman\n---\nSecond.\n");
    put(factory, "skills/style/SKILL.md", "Second.\n");
    put(factory, "skills/extra/SKILL.md", "Extra.\n");
    const failed = await run();
    expect(failed.code).toBe(2);
    expect(failed.errors).toMatch(/2 of 3 changes were made; fix this and compile again/);
    expect(read(FOREMAN)).toContain("Second.");
    expect(read(SKILL)).toContain("Write plainly.");

    rmSync(obstacle, { recursive: true });
    put(factory, "workers/foreman/worker.md", "---\nworkerRole: foreman\n---\nThird.\n");
    rmSync(join(factory, "skills/extra"), { recursive: true });
    expect(await run()).toMatchObject({ code: 0, errors: "" });
    expect(read(FOREMAN)).toContain("Third.");
    expect(read(SKILL)).toBe("Second.\n");
    expect(existsSync(join(repo, ".claude/skills/extra"))).toBe(false);
    expect(JSON.parse(read(MANIFEST))).not.toHaveProperty("pending");
  });

  it("replaces its own file by a directory, and the reverse", async () => {
    put(factory, "skills/style/ref", "file\n");
    await run();
    rmSync(join(factory, "skills/style/ref"));
    put(factory, "skills/style/ref/a.md", "a\n");
    expect((await run()).code).toBe(0);
    expect(read(".claude/skills/style/ref/a.md")).toBe("a\n");
    rmSync(join(factory, "skills/style/ref"), { recursive: true });
    put(factory, "skills/style/ref", "file\n");
    expect((await run()).code).toBe(0);
    expect(read(".claude/skills/style/ref")).toBe("file\n");
  });

  it("does not replace a directory that holds someone else's file", async () => {
    put(factory, "skills/style/ref/a.md", "a\n");
    await run();
    put(repo, ".claude/skills/style/ref/mine.md", "mine\n");
    rmSync(join(factory, "skills/style/ref"), { recursive: true });
    put(factory, "skills/style/ref", "file\n");
    const { code, errors } = await run({ force: true });
    expect(code).toBe(1);
    expect(errors).toContain("ref is a directory");
    expect(read(".claude/skills/style/ref/a.md")).toBe("a\n");
  });

  it("does not delete a file whose name only changed case, where case is ignored", async () => {
    await run();
    // Stand in for such a file system: the old and the new path are one file.
    mkdirSync(join(repo, ".claude/skills/STYLE"));
    for (const f of ["SKILL.md", "run.sh"]) linkSync(join(repo, ".claude/skills/style", f), join(repo, ".claude/skills/STYLE", f));
    const manifest = read(MANIFEST).replaceAll("skills/style/", "skills/STYLE/");
    put(repo, MANIFEST, manifest);
    const { code, output } = await run();
    expect(code).toBe(0);
    expect(output).not.toContain("delete");
    expect(read(MANIFEST)).toContain(SKILL);
  });

  it("restores the executable bit", async () => {
    await run();
    const script = join(repo, ".claude/skills/style/run.sh");
    chmodSync(script, 0o644);
    expect((await run()).output).toContain("update .claude/skills/style/run.sh\n");
    expect(statSync(script).mode & 0o111).not.toBe(0);
  });

  it("ignores manifest entries outside the directories it writes", async () => {
    await run();
    put(dir, "outside.txt", "x");
    put(repo, "README.md", "x");
    put(repo, ".claude/settings.json", "x");
    const hash = "2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881"; // sha256 of "x"
    const manifest = JSON.parse(read(MANIFEST)) as { files: Record<string, string> };
    for (const p of ["../outside.txt", ".claude/skills/../../README.md", "README.md", ".claude/settings.json"]) manifest.files[p] = hash;
    put(repo, MANIFEST, JSON.stringify(manifest));
    expect((await run()).code).toBe(0);
    expect(existsSync(join(dir, "outside.txt"))).toBe(true);
    expect(existsSync(join(repo, "README.md"))).toBe(true);
    expect(existsSync(join(repo, ".claude/settings.json"))).toBe(true);
  });

  it("refuses a damaged manifest", async () => {
    for (const content of ["{", "null", "[]", '{"files": 1}', '{"files": [], "pending": {}}']) {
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

    put(repo, FOREMAN, "hand-written\n");
    expect((await run({ dryRun: true })).code).toBe(1);
    expect((await run({ dryRun: true, force: true })).code).toBe(0);
    expect(read(FOREMAN)).toBe("hand-written\n");
    expect(existsSync(join(repo, MANIFEST))).toBe(false);
  });

  it("prints the fidelity report", async () => {
    const { output } = await run({}, join(import.meta.dirname, "../../harness-claude-code/test/fixtures/lossy"));
    expect(output).toMatch(/\nHas no effect in Claude Code:\n {2}- .*\n[\s\S]*\nWorks, but not exactly as OFS describes:\n {2}- [\s\S]*\nNeeds something from you:\n {2}- /);
    expect(output).toContain("  - secrets (coder, foreman, outsider): Set TOKEN in the environment");
  });

  it("passes on the validator's warnings", async () => {
    const warned = join(FIXTURES, "2-symlink");
    expect((await run({}, warned)).errors).toContain("warning OFS-2-symlink");
    expect(JSON.parse((await run({ json: true }, warned)).output)).toMatchObject({ compiled: true, diagnostics: [{ code: "OFS-2-symlink" }] });
  });

  it("quotes the foreman's name for the shell when it needs it", async () => {
    cpSync(join(factory, "workers/foreman"), join(factory, "workers/the boss's"), { recursive: true });
    rmSync(join(factory, "workers/foreman"), { recursive: true });
    expect((await run({ dryRun: true, json: true })).output).toContain(String.raw`claude --agent 'the boss'\\''s'`);
  });

  it("takes its options from the command line", async () => {
    await createProgram().parseAsync(["node", "ofs-kit", "compile", factory, "--out", repo, "--dry-run"]);
    expect(readdirSync(repo)).toEqual([]);
    await createProgram().parseAsync(["node", "ofs-kit", "compile", factory, "--out", repo]);
    expect(existsSync(join(repo, FOREMAN))).toBe(true);
    expect(process.exitCode).toBe(0);
  });

  it("does not compile an invalid factory", async () => {
    const { code, errors } = await run({}, join(FIXTURES, "5.2-foreman-count-two"));
    expect(code).toBe(1);
    expect(errors).toContain("OFS-5.2-foreman-count");
    expect(readdirSync(repo)).toEqual([]);
  });

  it("exits 2 when a directory is missing", async () => {
    expect(await run({ out: join(dir, "nope") })).toMatchObject({ code: 2, errors: expect.stringContaining("cannot read --out") as string });
    expect(await run({}, join(dir, "nope"))).toMatchObject({ code: 2, errors: expect.stringContaining("cannot read factory root") as string });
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
