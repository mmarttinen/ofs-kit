import { isMap, isScalar, isSeq, LineCounter, parseAllDocuments, type Document, type Node } from "yaml";
import { diag, type Diagnostic } from "./diagnostics.js";

/** A parsed YAML document or Markdown frontmatter, with what is needed to point at its nodes. */
export interface ParsedFile {
  /** Path relative to the factory root, `/`-separated. */
  file: string;
  /** Plain JS value of the YAML mapping; undefined when the file failed to parse. */
  data: Record<string, unknown> | undefined;
  /** Raw Markdown body after the frontmatter (Markdown files only), LF line endings. */
  body?: string;
  /** 1-based line of the body's first line in the file (Markdown files only). */
  bodyLine?: number;
  doc?: Document;
  lineCounter?: LineCounter;
  /** Lines in the file before the YAML text starts (1 for frontmatter after `---`). */
  lineOffset: number;
}

export type PathSegment = string | number;

/** Normalizes CRLF and lone CR to LF and strips a leading byte order mark. */
export function normalizeText(text: string): string {
  return text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
}

/** Decodes UTF-8 strictly; returns undefined for invalid bytes. */
export function decodeUtf8(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

function parseYamlMapping(
  file: string,
  text: string,
  lineOffset: number,
  diagnostics: Diagnostic[],
  emptyIsMapping: boolean,
): ParsedFile {
  const lineCounter = new LineCounter();
  const docs = parseAllDocuments(text, { lineCounter, uniqueKeys: true, prettyErrors: false });
  const result: ParsedFile = { file, data: undefined, lineCounter, lineOffset };
  const pos = (offset: number) => {
    const { line, col } = lineCounter.linePos(offset);
    return { file, line: line + lineOffset, column: col };
  };

  const list = Array.isArray(docs) ? docs : [];
  if (list.length > 1) {
    diagnostics.push(diag("OFS-3-not-mapping", "File must contain a single YAML document", pos(list[1]!.range[0])));
    return result;
  }
  const doc = list[0];
  if (!doc) {
    if (emptyIsMapping) result.data = {};
    else diagnostics.push(diag("OFS-3-not-mapping", "File is empty; expected a YAML mapping", { file, line: 1 + lineOffset }));
    return result;
  }
  result.doc = doc;
  if (doc.errors.length > 0) {
    for (const e of doc.errors) {
      const code = e.code === "DUPLICATE_KEY" ? "OFS-3-duplicate-key" : "OFS-3-yaml-syntax";
      const message = e.message.split("\n")[0]!.replace(/ at line \d+, column \d+:?$/, "");
      diagnostics.push(diag(code, message, pos(e.pos[0])));
    }
    return result;
  }
  const contents = doc.contents;
  if (contents === null || (isScalar(contents) && contents.value === null)) {
    if (emptyIsMapping) result.data = {};
    else diagnostics.push(diag("OFS-3-not-mapping", "File is empty; expected a YAML mapping", { file, line: 1 + lineOffset }));
    return result;
  }
  if (!isMap(contents)) {
    diagnostics.push(diag("OFS-3-not-mapping", "Expected a YAML mapping at the top level", pos(contents.range?.[0] ?? 0)));
    return result;
  }
  try {
    result.data = doc.toJS({ maxAliasCount: 100 }) as Record<string, unknown>;
  } catch (err) {
    // toJS throws when alias expansion exceeds maxAliasCount (a "billion laughs" document).
    const reason = err instanceof Error ? err.message : String(err);
    diagnostics.push(diag("OFS-3-yaml-syntax", `Cannot expand YAML aliases: ${reason}`, pos(contents.range?.[0] ?? 0)));
  }
  return result;
}

/** Parses a YAML resource file (already normalized). */
export function parseYamlFile(file: string, text: string, diagnostics: Diagnostic[]): ParsedFile {
  return parseYamlMapping(file, text, 0, diagnostics, false);
}

/** Parses a Markdown file with YAML frontmatter (already normalized). */
export function parseMarkdownFile(file: string, text: string, diagnostics: Diagnostic[]): ParsedFile {
  const lines = text.split("\n");
  if (!/^---[ \t]*$/.test(lines[0] ?? "")) {
    diagnostics.push(diag("OFS-3-frontmatter-fence", "File must begin with a --- frontmatter fence", { file, line: 1, column: 1 }));
    return { file, data: undefined, lineOffset: 0 };
  }
  const close = lines.findIndex((l, i) => i > 0 && /^---[ \t]*$/.test(l));
  if (close === -1) {
    diagnostics.push(diag("OFS-3-frontmatter-fence", "Frontmatter has no closing --- fence", { file, line: 1, column: 1 }));
    return { file, data: undefined, lineOffset: 0 };
  }
  const yamlText = lines.slice(1, close).join("\n");
  const parsed = parseYamlMapping(file, yamlText, 1, diagnostics, true);
  parsed.body = lines.slice(close + 1).join("\n");
  parsed.bodyLine = close + 2;
  return parsed;
}

/** Finds the YAML node at `path` (or its nearest existing ancestor) and returns its position. */
export function locate(
  parsed: ParsedFile | undefined,
  path: readonly PathSegment[],
  options: { key?: boolean } = {},
): { file?: string; line?: number; column?: number } {
  if (!parsed) return {};
  const { doc, lineCounter } = parsed;
  if (!doc || !lineCounter) return { file: parsed.file, line: 1 + parsed.lineOffset };
  let node: Node | null = doc.contents;
  let range = node?.range;
  for (let i = 0; i < path.length && node; i++) {
    const seg = path[i];
    const last = i === path.length - 1;
    if (isMap(node)) {
      const pair = node.items.find((p) => isScalar(p.key) && String(p.key.value) === String(seg));
      if (!pair) break;
      const keyNode = pair.key as Node;
      if (last && options.key) {
        range = keyNode.range;
        break;
      }
      node = (pair.value as Node | null) ?? null;
      range = node?.range ?? keyNode.range;
    } else if (isSeq(node) && typeof seg === "number") {
      const item = node.items[seg] as Node | undefined;
      if (!item) break;
      node = item;
      range = item.range;
    } else break;
  }
  if (!range) return { file: parsed.file, line: 1 + parsed.lineOffset };
  const { line, col } = lineCounter.linePos(range[0]);
  return { file: parsed.file, line: line + parsed.lineOffset, column: col };
}

export function pointerToPath(pointer: string): PathSegment[] {
  if (pointer === "") return [];
  return pointer
    .slice(1)
    .split("/")
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"))
    .map((s) => (/^\d+$/.test(s) ? Number(s) : s));
}

export function pathToPointer(path: readonly PathSegment[]): string {
  return path.map((s) => "/" + String(s).replace(/~/g, "~0").replace(/\//g, "~1")).join("");
}
