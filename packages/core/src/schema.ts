import { readdirSync, readFileSync } from "node:fs";
import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";
import { CODES, diag, type Code, type Diagnostic } from "./diagnostics.js";
import { locate, pointerToPath, type ParsedFile } from "./source.js";

/** Resource kinds that have a JSON Schema. */
export type SchemaKind =
  | "factory"
  | "worker"
  | "automation"
  | "runner"
  | "webhook"
  | "scorer"
  | "benchmark-suite"
  | "benchmark-task";

const SCHEMA_DIR = new URL("../schemas/", import.meta.url);

let validators: Map<SchemaKind, ValidateFunction> | undefined;

/** Every schema object that ajv compiles on its own (roots and $defs), named `file#/$defs/name`. */
const roots = new Map<object, string>();

function getValidator(kind: SchemaKind): ValidateFunction {
  if (!validators) {
    // strictTypes is an ajv lint, not part of JSON Schema; the OFS schemas use
    // valid patterns it flags (for example `required` inside `not`).
    // inlineRefs: false makes every $defs entry its own compiled schema, so an
    // error's schemaPath is relative to a known root (see errorOrigin).
    const ajv = new Ajv2020({
      allErrors: true,
      verbose: true,
      strict: true,
      strictTypes: false,
      strictRequired: false,
      inlineRefs: false,
    });
    // The vendored schemas have no $id; they reference each other by file name.
    for (const name of readdirSync(SCHEMA_DIR)) {
      if (!name.endsWith(".schema.json")) continue;
      const schema = JSON.parse(readFileSync(new URL(name, SCHEMA_DIR), "utf8")) as { $defs?: Record<string, object> };
      roots.set(schema, `${name}#`);
      for (const [def, value] of Object.entries(schema.$defs ?? {})) roots.set(value, `${name}#/$defs/${def}`);
      ajv.addSchema(schema, name);
    }
    validators = new Map();
    for (const k of ["factory", "worker", "automation", "runner", "webhook", "scorer", "benchmark-suite", "benchmark-task"] as const) {
      validators.set(k, ajv.getSchema(`${k}.schema.json`)!);
    }
  }
  return validators.get(kind)!;
}

/**
 * Names the schema location an error comes from, such as
 * `automation.schema.json#/$defs/trigger/allOf/0/then`. ajv's schemaPath is
 * relative to whichever root was compiled, so find the root from which that
 * path leads to the error's parentSchema object.
 */
function errorOrigin(e: ErrorObject): string {
  const segs = e.schemaPath.replace(/^#\/?/, "").split("/").filter(Boolean).slice(0, -1);
  for (const [root, name] of roots) {
    let cur: unknown = root;
    for (const s of segs) cur = (cur as Record<string, unknown> | undefined)?.[s.replace(/~1/g, "/").replace(/~0/g, "~")];
    if (cur === e.parentSchema) return segs.length ? `${name}/${segs.join("/")}` : name;
  }
  return e.schemaPath;
}

const isWithin = (pointer: string, base: string) => pointer === base || pointer.startsWith(base + "/");

/**
 * Drops ajv errors that only explain a failed combinator: the branch errors
 * collected just before a failed oneOf/anyOf (ajv appends them immediately
 * before the combinator's own error), and the `if` keyword's summary error,
 * whose `then`/`else` errors are reported on their own.
 *
 * Known limit: ajv gives no marker for where a combinator's branch errors
 * start, so every contiguous earlier error at or below the combinator's
 * instance path is dropped. An unrelated keyword failing at the same path just
 * before a oneOf would be hidden too. No OFS 0.1 schema has that shape (the
 * fixtures would show it); recheck when the spec pin moves. A schemaPath prefix
 * test would not work instead: branch errors reached through a $ref carry the
 * referenced schema's path.
 */
function pruneErrors(errors: ErrorObject[]): ErrorObject[] {
  const drop = new Set<number>();
  errors.forEach((e, i) => {
    if (e.keyword === "if") drop.add(i);
    if (e.keyword === "oneOf" || e.keyword === "anyOf") {
      for (let j = i - 1; j >= 0 && isWithin(errors[j]!.instancePath, e.instancePath); j--) drop.add(j);
    }
    if (e.keyword === "propertyNames") {
      // The name schema's own errors, just before, repeat the propertyNames error.
      for (let j = i - 1; j >= 0 && errors[j]!.instancePath === e.instancePath; j--) drop.add(j);
    }
  });
  return errors.filter((_, i) => !drop.has(i));
}

function codeFor(kind: SchemaKind, e: ErrorObject): Code {
  if (e.keyword === "additionalProperties") return "OFS-1-unknown-key";
  const o = errorOrigin(e);
  if (o.startsWith("common.schema.json#/$defs/modelXorHarness")) return "OFS-4-model-xor-harness";
  switch (kind) {
    case "factory":
      if (e.instancePath === "/schemaVersion") return "OFS-1-schema-version";
      if (o.startsWith("factory.schema.json#/$defs/blueprintStageName") || (o === "factory.schema.json#/$defs/blueprintStages" && e.keyword === "propertyNames")) return "OFS-5.3-stage-name-invalid";
      if (o === "factory.schema.json#/$defs/blueprintStage" && e.keyword === "oneOf") return "OFS-5.3-stage-kind";
      break;
    case "automation":
      if (o.startsWith("automation.schema.json#/allOf/1")) return "OFS-5.4-stage-overrides";
      if (o.startsWith("automation.schema.json#/$defs/trigger/allOf")) return "OFS-5.4-schedule";
      break;
    case "runner":
      if (o.startsWith("runner.schema.json#/allOf") || (o.startsWith("runner.schema.json#/properties/platform/properties/linux") && e.keyword === "required")) return "OFS-5.5-platform";
      break;
    case "webhook":
      if (o.startsWith("webhook.schema.json#/allOf")) return "OFS-5.6-signature-scheme";
      break;
    case "scorer":
      if (o === "scorer.schema.json#" && e.keyword === "oneOf") return "OFS-5.7-target";
      break;
    case "benchmark-suite":
      if (o === "benchmark-suite.schema.json#" && e.keyword === "oneOf") return "OFS-5.8-target";
      if (e.instancePath === "/tasks" && e.keyword === "uniqueItems") return "OFS-5.8-task-unlisted";
      break;
    case "benchmark-task":
      if (e.instancePath.startsWith("/startingRepoRefs/") && e.keyword === "oneOf") return "OFS-5.8-commit-sha";
      break;
  }
  return "OFS-SCHEMA";
}

function describe(e: ErrorObject): string {
  const params = e.params as Record<string, unknown>;
  switch (e.keyword) {
    case "additionalProperties":
      return `unknown key "${String(params.additionalProperty)}"`;
    case "required":
      return `missing required key "${String(params.missingProperty)}"`;
    case "enum":
      return `must be one of: ${(params.allowedValues as unknown[]).map((v) => JSON.stringify(v)).join(", ")}`;
    case "const":
      return `must be ${JSON.stringify(params.allowedValue)}`;
    case "propertyNames":
      return `invalid name "${String(params.propertyName)}"`;
    default:
      return e.message ?? "is invalid";
  }
}

/** Validates one parsed file against its JSON Schema. Files that failed to parse are skipped. */
export function validateSchema(kind: SchemaKind, parsed: ParsedFile): Diagnostic[] {
  if (parsed.data === undefined) return [];
  const validate = getValidator(kind);
  if (validate(parsed.data)) return [];

  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const e of pruneErrors(validate.errors ?? [])) {
    const code = codeFor(kind, e);
    const params = e.params as Record<string, unknown>;
    let path = pointerToPath(e.instancePath);
    let atKey = false;
    if (e.keyword === "additionalProperties" || e.keyword === "propertyNames") {
      path = [...path, String(params.additionalProperty ?? params.propertyName)];
      atKey = true;
    }
    const pointer = e.instancePath + (atKey ? `/${String(path[path.length - 1])}` : "");
    const what = pointer === "" ? "" : `${pointer}: `;
    const message =
      code === "OFS-SCHEMA" || code === "OFS-1-unknown-key" ? `${what}${describe(e)}` : `${what}${CODES[code].summary}`;
    const key = `${code}|${pointer}|${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(
      diag(code, message, { ...locate(parsed, path, { key: atKey }), pointer }, code === "OFS-SCHEMA" ? `schemas/${kind}.schema.json` : undefined),
    );
  }
  return out;
}
