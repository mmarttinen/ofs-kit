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

function getValidator(kind: SchemaKind): ValidateFunction {
  if (!validators) {
    // strictTypes is an ajv lint, not part of JSON Schema; the OFS schemas use
    // valid patterns it flags (for example `required` inside `not`).
    // inlineRefs: false keeps $defs names in error schema paths, which the
    // code mapping below relies on.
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
      if (name.endsWith(".schema.json")) {
        ajv.addSchema(JSON.parse(readFileSync(new URL(name, SCHEMA_DIR), "utf8")), name);
      }
    }
    validators = new Map();
    for (const k of ["factory", "worker", "automation", "runner", "webhook", "scorer", "benchmark-suite", "benchmark-task"] as const) {
      validators.set(k, ajv.getSchema(`${k}.schema.json`)!);
    }
  }
  return validators.get(kind)!;
}

const isWithin = (pointer: string, base: string) => pointer === base || pointer.startsWith(base + "/");

/**
 * Drops ajv errors that only explain a failed combinator: the branch errors
 * collected just before a failed oneOf/anyOf (ajv appends them immediately
 * before the combinator's own error), and the `if` keyword's summary error,
 * whose `then`/`else` errors are reported on their own.
 */
function pruneErrors(errors: ErrorObject[]): ErrorObject[] {
  const drop = new Set<number>();
  errors.forEach((e, i) => {
    if (e.keyword === "if") drop.add(i);
    if (e.keyword === "oneOf" || e.keyword === "anyOf") {
      for (let j = i - 1; j >= 0 && isWithin(errors[j]!.instancePath, e.instancePath); j--) drop.add(j);
    }
    if (e.keyword === "propertyNames") {
      // The name schema's own errors repeat the propertyNames error.
      for (let j = i - 1; j >= 0 && errors[j]!.propertyName !== undefined; j--) drop.add(j);
    }
  });
  return errors.filter((_, i) => !drop.has(i));
}

function codeFor(kind: SchemaKind, e: ErrorObject): Code {
  const p = e.schemaPath;
  if (e.keyword === "additionalProperties") return "OFS-1-unknown-key";
  if (p.includes("/$defs/modelXorHarness")) return "OFS-4-model-xor-harness";
  switch (kind) {
    case "factory":
      if (e.instancePath === "/schemaVersion") return "OFS-1-schema-version";
      if (e.keyword === "propertyNames" && p.includes("/$defs/blueprintStages/")) return "OFS-5.3-stage-name-invalid";
      if (p.startsWith("factory.schema.json#/$defs/blueprintStage/oneOf")) return "OFS-5.3-stage-kind";
      break;
    case "automation":
      if (p.startsWith("#/allOf/1/")) return "OFS-5.4-stage-overrides";
      if (p.includes("/$defs/trigger/allOf/")) return "OFS-5.4-schedule";
      break;
    case "runner":
      if (p.startsWith("#/allOf/") || isWithin(e.instancePath, "/platform/linux") && e.keyword === "required") return "OFS-5.5-platform";
      break;
    case "webhook":
      if (p.startsWith("#/allOf/")) return "OFS-5.6-signature-scheme";
      break;
    case "scorer":
      if (p.startsWith("#/oneOf")) return "OFS-5.7-target";
      break;
    case "benchmark-suite":
      if (p.startsWith("#/oneOf")) return "OFS-5.8-target";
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
