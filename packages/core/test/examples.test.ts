import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateFactory } from "../src/index.js";

const EXAMPLES = join(import.meta.dirname, "../../../examples");

/** Example factories must stay valid with no diagnostics at all, warnings included. */
describe("examples", () => {
  const names = readdirSync(EXAMPLES, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);

  it("exist", () => {
    expect(names).toContain("issue-to-pr");
  });

  for (const name of names) {
    it(`${name} is valid with no diagnostics`, async () => {
      const result = await validateFactory(join(EXAMPLES, name));
      expect(result.diagnostics).toEqual([]);
      expect(result.resolved).toBeDefined();
    });
  }
});
