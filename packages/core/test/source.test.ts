import { describe, expect, it } from "vitest";
import type { Diagnostic } from "../src/diagnostics.js";
import { locate, normalizeText, parseMarkdownFile, parseYamlFile, pathToPointer, pointerToPath } from "../src/source.js";

describe("normalizeText", () => {
  it("turns CRLF and lone CR into LF and drops a BOM", () => {
    expect(normalizeText("\uFEFFa\r\nb\rc\n")).toBe("a\nb\nc\n");
  });
});

describe("parseMarkdownFile", () => {
  it("splits frontmatter from body and keeps the body raw", () => {
    const diags: Diagnostic[] = [];
    const f = parseMarkdownFile("w.md", "---\na: 1\n---\n# Title\n\n---\nmore\n", diags);
    expect(diags).toEqual([]);
    expect(f.data).toEqual({ a: 1 });
    expect(f.body).toBe("# Title\n\n---\nmore\n");
    expect(f.bodyLine).toBe(4);
  });

  it("treats empty frontmatter as an empty mapping", () => {
    const diags: Diagnostic[] = [];
    expect(parseMarkdownFile("w.md", "---\n---\nbody\n", diags).data).toEqual({});
    expect(diags).toEqual([]);
  });

  it("reports frontmatter positions as file lines", () => {
    const diags: Diagnostic[] = [];
    const f = parseMarkdownFile("w.md", "---\na: 1\nb:\n  c: 2\n---\n", diags);
    expect(locate(f, ["b", "c"])).toEqual({ file: "w.md", line: 4, column: 6 });
    expect(locate(f, ["b"], { key: true })).toEqual({ file: "w.md", line: 3, column: 1 });
  });
});

describe("parseYamlFile", () => {
  it("rejects duplicate keys with their position", () => {
    const diags: Diagnostic[] = [];
    parseYamlFile("f.yaml", "a: 1\nb: 2\na: 3\n", diags);
    expect(diags.map((d) => [d.code, d.line])).toEqual([["OFS-3-duplicate-key", 3]]);
  });

  it("does not apply YAML 1.1 merge keys", () => {
    const diags: Diagnostic[] = [];
    const f = parseYamlFile("f.yaml", "base: &b\n  x: 1\nother:\n  <<: *b\n", diags);
    expect(f.data?.other).toEqual({ "<<": { x: 1 } });
  });

  it("falls back to the nearest existing node", () => {
    const diags: Diagnostic[] = [];
    const f = parseYamlFile("f.yaml", "a:\n  b: 1\n", diags);
    expect(locate(f, ["a", "missing"])).toEqual({ file: "f.yaml", line: 2, column: 3 });
  });
});

describe("JSON pointers", () => {
  it("round-trip with escaping", () => {
    const path = ["a/b", "c~d", 0];
    expect(pointerToPath(pathToPointer(path))).toEqual(path);
  });
});
