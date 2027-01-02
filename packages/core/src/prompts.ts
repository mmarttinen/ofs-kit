import { readFile } from "node:fs/promises";
import { join, posix } from "node:path";
import type { BlueprintLeafStage } from "./model.js";
import { decodeUtf8, normalizeText } from "./source.js";

/**
 * The path of a `prompt: { file }`, normalized relative to the factory root,
 * or undefined when it points outside the root.
 */
export function promptFilePath(file: string): string | undefined {
  const rel = posix.normalize(file.replace(/\\/g, "/"));
  return posix.isAbsolute(rel) || rel === ".." || rel.startsWith("../") ? undefined : rel;
}

/** The text of a leaf stage's prompt, read from its file when it names one. The factory must be valid. */
export async function readStagePrompt(root: string, prompt: BlueprintLeafStage["prompt"]): Promise<string> {
  if (typeof prompt === "string") return prompt;
  const rel = promptFilePath(prompt.file);
  if (rel === undefined) throw new Error(`Prompt file "${prompt.file}" is outside the factory root`);
  const text = decodeUtf8(await readFile(join(root, rel)));
  if (text === undefined) throw new Error(`Prompt file ${rel} is not valid UTF-8`);
  return normalizeText(text);
}
