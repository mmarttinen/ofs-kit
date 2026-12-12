import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CODES, validateFactory, type Code } from "../src/index.js";

interface Expected {
  code: string;
  file?: string;
  line?: number;
}

const FIXTURES = join(import.meta.dirname, "fixtures");

/**
 * Each fixture directory is a factory plus expect.json: the exact diagnostics
 * (code, file and line) validation must produce, warnings included. An empty
 * list means the factory is valid. expect.json sits at the factory root, where
 * the loader ignores files it does not know.
 */
describe("fixtures", () => {
  for (const name of readdirSync(FIXTURES).sort()) {
    it(name, async () => {
      const root = join(FIXTURES, name);
      const expected = JSON.parse(readFileSync(join(root, "expect.json"), "utf8")) as Expected[];
      const { diagnostics, valid } = await validateFactory(root);
      const actual = diagnostics.map((d) => ({
        code: d.code,
        ...(d.file !== undefined ? { file: d.file } : {}),
        ...(d.line !== undefined ? { line: d.line } : {}),
      }));
      expect(actual).toEqual(expected);
      expect(valid).toBe(!expected.some((e) => CODES[e.code as Code].severity === "error"));
    });
  }
});
