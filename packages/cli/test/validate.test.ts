import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { runValidate, VERSION } from "../src/index.js";

const FIXTURES = join(import.meta.dirname, "../../core/test/fixtures");

async function run(dir: string, json = false) {
  let output = "";
  const code = await runValidate(join(FIXTURES, dir), { json }, (s) => (output += s));
  return { code, output };
}

describe("ofs-kit validate", () => {
  it("exits 0 for a valid factory", async () => {
    const { code, output } = await run("valid-minimal");
    expect(code).toBe(0);
    expect(output).toMatch(/valid\n$/);
  });

  it("exits 1 and prints file:line:column diagnostics", async () => {
    const { code, output } = await run("3-duplicate-key");
    expect(code).toBe(1);
    expect(output).toContain("factory.yaml:6:1: error OFS-3-duplicate-key:");
  });

  it("prints machine-readable JSON with --json", async () => {
    const { code, output } = await run("5.2-foreman-count-two", true);
    expect(code).toBe(1);
    const result = JSON.parse(output) as { valid: boolean; diagnostics: { code: string; file: string }[] };
    expect(result.valid).toBe(false);
    expect(result.diagnostics.map((d) => d.file)).toEqual(["workers/foreman/worker.md", "workers/second/worker.md"]);
  });

  it("prints JSON and exits 2 when the root cannot be read", async () => {
    let output = "";
    const code = await runValidate(join(FIXTURES, "no-such-dir"), { json: true }, (s) => (output += s));
    expect(code).toBe(2);
    const result = JSON.parse(output) as { valid: boolean; error: string };
    expect(result.valid).toBe(false);
    expect(result.error).toMatch(/ENOENT/);
  });

  it("reports the version from the CLI's package.json", () => {
    const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8")) as { version: string };
    expect(VERSION).toBe(pkg.version);
  });

  it("exits 0 with warnings only", async () => {
    const { code, output } = await run("2-symlink");
    expect(code).toBe(0);
    expect(output).toContain("warning OFS-2-symlink");
  });
});
