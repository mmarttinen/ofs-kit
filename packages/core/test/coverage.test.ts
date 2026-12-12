import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CODES } from "../src/index.js";

const here = import.meta.dirname;
const FIXTURES = join(here, "fixtures");
const SPEC_NOTES = readFileSync(join(here, "../../../docs/spec-notes.md"), "utf8");
const codes = Object.keys(CODES);

/** Codes no fixture can trigger (git does not store permissions); a unit test covers each. */
const UNIT_TESTED: Record<string, string> = {
  "OFS-2-unreadable": "test/loader.test.ts",
};

describe("code registry", () => {
  it("every code has at least one fixture that expects it", () => {
    const seen = new Set<string>(Object.keys(UNIT_TESTED));
    for (const name of readdirSync(FIXTURES)) {
      const expected = JSON.parse(readFileSync(join(FIXTURES, name, "expect.json"), "utf8")) as { code: string }[];
      for (const e of expected) seen.add(e.code);
    }
    expect(codes.filter((c) => !seen.has(c))).toEqual([]);
  });

  it("docs/spec-notes.md documents every code, and no code that does not exist", () => {
    const documented = new Set(SPEC_NOTES.match(/`(OFS(?:KIT)?-[A-Za-z0-9.-]+)`/g)?.map((m) => m.slice(1, -1)) ?? []);
    expect(codes.filter((c) => !documented.has(c))).toEqual([]);
    expect([...documented].filter((c) => !(c in CODES))).toEqual([]);
  });

  it("OFS codes cite the SPEC.md section in their name", () => {
    for (const [code, info] of Object.entries(CODES)) {
      const m = /^OFS-(\d+(?:\.\d+)?)-/.exec(code);
      if (m) expect(info.specRef).toBe(`SPEC.md §${m[1]}`);
    }
  });
});

describe("package boundaries", () => {
  it("core imports no other @ofs-kit package", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith(".ts") && /from\s+["']@ofs-kit\//.test(readFileSync(p, "utf8"))) offenders.push(p);
      }
    };
    walk(join(here, "../src"));
    expect(offenders).toEqual([]);
  });
});
