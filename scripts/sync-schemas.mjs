// Copies the vendored OFS JSON Schemas (and their license) into
// packages/core/schemas so the published package works without the submodule.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = join(root, "vendor/open-factory-spec");
const out = join(root, "packages/core/schemas");

if (!existsSync(join(spec, "schemas"))) {
  console.error(
    "vendor/open-factory-spec is missing. Run: git submodule update --init",
  );
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const f of readdirSync(join(spec, "schemas"))) {
  if (f.endsWith(".schema.json")) cpSync(join(spec, "schemas", f), join(out, f));
}
cpSync(join(spec, "LICENSE"), join(out, "LICENSE"));
