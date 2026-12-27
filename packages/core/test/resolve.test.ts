import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadFactory, validateFactory, type ResolvedFactory } from "../src/index.js";
import { resolveFactory } from "../src/resolve.js";

const FIXTURES = join(import.meta.dirname, "fixtures");

/** The resolved model as JSON: Maps become objects, and the machine-specific root is dropped. */
function toJson(resolved: ResolvedFactory): unknown {
  const { root: _root, workers, automations, ...rest } = resolved;
  return { ...rest, workers: Object.fromEntries(workers), automations: Object.fromEntries(automations) };
}

/**
 * Fixtures with a resolved.json hold the exact resolved model of the
 * factory, written and checked by hand against SPEC.md §4.
 */
describe("resolved model", () => {
  for (const name of readdirSync(FIXTURES).sort()) {
    const expectedFile = join(FIXTURES, name, "resolved.json");
    if (!existsSync(expectedFile)) continue;
    it(name, async () => {
      const { resolved, diagnostics } = await validateFactory(join(FIXTURES, name));
      expect(diagnostics).toEqual([]);
      expect(resolved).toBeDefined();
      expect(toJson(resolved!)).toEqual(JSON.parse(readFileSync(expectedFile, "utf8")));
    });
  }

  it("is present for every valid fixture and absent for every invalid one", async () => {
    for (const name of readdirSync(FIXTURES)) {
      const { valid, resolved } = await validateFactory(join(FIXTURES, name));
      expect({ name, resolved: resolved !== undefined }).toEqual({ name, resolved: valid });
    }
  });

  it("resolveFactory (internal) throws when given a factory that did not validate", async () => {
    const { factory } = await loadFactory(join(FIXTURES, "5.2-foreman-count-two"));
    expect(() => resolveFactory(factory)).toThrow(/validated without errors/);
    const broken = await loadFactory(join(FIXTURES, "3-yaml-syntax-foreman"));
    expect(() => resolveFactory(broken.factory)).toThrow(/validated without errors/);
  });

  it("does not share mutable values between workers, automations and the raw files", async () => {
    const { resolved, factory } = await validateFactory(join(FIXTURES, "resolve-settings"));
    const foreman = resolved!.workers.get("foreman")!;
    foreman.settings.secrets.push("X");
    foreman.settings.harness.extensions["x-test"] = 1;
    expect(resolved!.workers.get("clearer")!.settings.secrets).toEqual([]);
    expect(resolved!.automations.get("repos")!.settings.secrets).toEqual(["C"]);
    expect(resolved!.workers.get("replacer")!.settings.harness.extensions).toEqual({});
    foreman.settings.requiredRepos[0]!.deferred = true;
    expect(resolved!.repositories[0]!.deferred).toBe(false);
    expect(resolved!.automations.get("repos")!.settings.requiredRepos[0]!.deferred).toBe(false);
    resolved!.workers.get("replacer")!.settings.secrets.push("Y");
    expect(factory.workers.get("replacer")!.data!.secrets).toEqual(["B", "C"]);
  });
});
