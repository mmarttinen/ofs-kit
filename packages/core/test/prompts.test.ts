import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readStagePrompt } from "../src/index.js";
import { promptFilePath } from "../src/prompts.js";

describe("stage prompts", () => {
  it("normalizes paths and refuses those outside the factory root", () => {
    expect(promptFilePath("./stages/../stages/a.md")).toBe("stages/a.md");
    expect(promptFilePath("stages\\a.md")).toBe("stages/a.md");
    for (const path of ["../a.md", "stages/../../a.md", "..", "/etc/passwd", "..\\a.md"]) expect(promptFilePath(path)).toBeUndefined();
  });

  it("reads inline text and files, and nothing outside the root", async () => {
    const root = mkdtempSync(join(tmpdir(), "ofs-kit-"));
    writeFileSync(join(root, "a.md"), "one\r\ntwo");
    expect(await readStagePrompt(root, "inline")).toBe("inline");
    expect(await readStagePrompt(root, { file: "./a.md" })).toBe("one\ntwo");
    await expect(readStagePrompt(join(root, "sub"), { file: "../a.md" })).rejects.toThrow("outside the factory root");
  });
});
