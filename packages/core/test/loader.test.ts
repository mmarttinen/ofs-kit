import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { validateFactory } from "../src/index.js";

// Permission bits do not stop root, so these run in CI (non-root) but not as root.
const isRoot = process.getuid?.() === 0;

describe("loader", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) {
      chmodSync(join(dir, "workers/helper"), 0o755);
      chmodSync(join(dir, "runners/r.yaml"), 0o644);
      rmSync(dir, { recursive: true, force: true });
    }
    dir = undefined;
  });

  it.skipIf(isRoot)("reports unreadable directories and files as OFS-2-unreadable", async () => {
    dir = mkdtempSync(join(tmpdir(), "ofs-kit-"));
    writeFileSync(join(dir, "factory.yaml"), 'schemaVersion: "0.1"\nname: t\nrepositories: []\nworkerDefaults:\n  model: m\n');
    mkdirSync(join(dir, "workers/foreman"), { recursive: true });
    writeFileSync(join(dir, "workers/foreman/worker.md"), "---\nworkerRole: foreman\n---\nHi.\n");
    mkdirSync(join(dir, "workers/helper"));
    mkdirSync(join(dir, "runners"));
    writeFileSync(join(dir, "runners/r.yaml"), "description: r\n");
    chmodSync(join(dir, "workers/helper"), 0o000);
    chmodSync(join(dir, "runners/r.yaml"), 0o000);

    const { diagnostics, valid } = await validateFactory(dir);
    expect(valid).toBe(false);
    expect(diagnostics.map((d) => `${d.code} ${d.file}`)).toEqual(["OFS-2-unreadable runners/r.yaml", "OFS-2-unreadable workers/helper/"]);
  });

  it("throws when the root itself is missing", async () => {
    await expect(validateFactory(join(tmpdir(), "ofs-kit-does-not-exist"))).rejects.toThrow();
  });
});
