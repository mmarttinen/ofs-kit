export type Severity = "error" | "warning";

export interface Diagnostic {
  /** Stable code, for example `OFS-5.2-foreman-count`. */
  code: string;
  severity: Severity;
  message: string;
  /** Path relative to the factory root, with `/` separators. */
  file?: string;
  /** 1-based line and column of the offending node, when known. */
  line?: number;
  column?: number;
  /** JSON Pointer into the file's YAML data, when the problem is a value. */
  pointer?: string;
  /** Where the rule comes from: a SPEC.md section or a schema file. */
  specRef: string;
}

interface CodeInfo {
  severity: Severity;
  specRef: string;
  summary: string;
}

/**
 * Every diagnostic code ofs-kit can emit. `OFS-<section>-*` codes enforce a
 * rule of SPEC.md section <section>; `OFS-SCHEMA` covers schema violations
 * that no more specific code describes; `OFSKIT-*` codes are ofs-kit's own and
 * are never errors, so a factory valid under the spec stays valid here.
 *
 * docs/spec-notes.md documents each code; a test keeps the two in step.
 */
export const CODES = {
  // §1 Versioning & extensibility
  "OFS-1-schema-version": { severity: "error", specRef: "SPEC.md §1", summary: 'factory.yaml must declare schemaVersion: "0.1"' },
  "OFS-1-unknown-key": { severity: "error", specRef: "SPEC.md §1", summary: "Unknown key; only x- prefixed extension keys are allowed" },

  // §2 Directory layout & identity
  "OFS-2-missing-factory": { severity: "error", specRef: "SPEC.md §2", summary: "No factory.yaml at the factory root" },
  "OFS-2-symlink": { severity: "warning", specRef: "SPEC.md §2", summary: "Symlink not followed" },
  "OFS-2-unreadable": { severity: "error", specRef: "SPEC.md §2", summary: "A file or directory in the factory tree cannot be read" },
  "OFS-2-missing-manifest": { severity: "warning", specRef: "SPEC.md §2", summary: "Resource directory without its manifest file is ignored" },

  // §3 File formats
  "OFS-3-encoding": { severity: "error", specRef: "SPEC.md §3", summary: "File is not valid UTF-8" },
  "OFS-3-yaml-syntax": { severity: "error", specRef: "SPEC.md §3", summary: "YAML syntax error" },
  "OFS-3-duplicate-key": { severity: "error", specRef: "SPEC.md §3", summary: "Duplicate mapping key" },
  "OFS-3-not-mapping": { severity: "error", specRef: "SPEC.md §3", summary: "Document must be a single YAML mapping" },
  "OFS-3-frontmatter-fence": { severity: "error", specRef: "SPEC.md §3", summary: "Markdown file must start with a --- fence and close it" },

  // §4 Inheritance & override semantics
  "OFS-4-model-xor-harness": { severity: "error", specRef: "SPEC.md §4", summary: "model and harness are mutually exclusive; workerDefaults declares exactly one" },

  // §5.1 Factory
  "OFS-5.1-repository-forge-required": { severity: "error", specRef: "SPEC.md §5.1", summary: "With several codeForges, every repository must declare codeForge" },
  "OFS-5.1-required-repo-unknown": { severity: "error", specRef: "SPEC.md §5.1", summary: "requiredRepos entry does not match a factory repository" },
  "OFS-5.1-required-repo-ambiguous": { severity: "error", specRef: "SPEC.md §5.1", summary: "requiredRepos entry matches repositories on several forges; add codeForge" },

  // §5.2 Workers
  "OFS-5.2-no-workers": { severity: "error", specRef: "SPEC.md §5.2", summary: "A factory must declare at least one worker" },
  "OFS-5.2-foreman-count": { severity: "error", specRef: "SPEC.md §5.2", summary: "Exactly one worker must declare workerRole: foreman" },
  "OFS-5.2-spawnable-by-unknown": { severity: "error", specRef: "SPEC.md §5.2", summary: "spawnableBy names a worker that does not exist" },
  "OFS-5.2-spawnable-by-with-blueprint": { severity: "error", specRef: "SPEC.md §5.2", summary: "spawnableBy must not be declared when factory.yaml has a blueprint" },
  "OFS-5.2-runner-missing": { severity: "error", specRef: "SPEC.md §5.2", summary: "runner names a file that does not exist under runners/" },

  // §5.3 Blueprint
  "OFS-5.3-root-worker-not-foreman": { severity: "error", specRef: "SPEC.md §5.3", summary: "blueprint.worker must name the foreman worker" },
  "OFS-5.3-stage-name-invalid": { severity: "error", specRef: "SPEC.md §5.3", summary: "Stage names are non-empty, contain no /, and are not start, end or foreman" },
  "OFS-5.3-stage-name-duplicate": { severity: "error", specRef: "SPEC.md §5.3", summary: "Stage names must be unique across the whole blueprint" },
  "OFS-5.3-stage-kind": { severity: "error", specRef: "SPEC.md §5.3", summary: "A stage is either a leaf with prompt or a nested scope with start and stages" },
  "OFS-5.3-stage-worker-unknown": { severity: "error", specRef: "SPEC.md §5.3", summary: "Stage worker does not exist in workers/" },
  "OFS-5.3-prompt-file-missing": { severity: "error", specRef: "SPEC.md §5.3", summary: "Stage prompt file does not exist inside the factory root" },
  "OFS-5.3-containment-cycle": { severity: "error", specRef: "SPEC.md §5.3", summary: "A worker cannot contain a scope staffed by itself" },
  "OFS-5.3-foreman-nested": { severity: "error", specRef: "SPEC.md §5.3", summary: "The foreman must not be staffed inside a nested scope" },
  "OFS-5.3-start-target": { severity: "error", specRef: "SPEC.md §5.3", summary: "start.to must target sibling stages in the same scope, never end" },
  "OFS-5.3-edge-target": { severity: "error", specRef: "SPEC.md §5.3", summary: "Stage to must target a sibling stage in the same scope, or end" },
  "OFS-5.3-end-unreachable": { severity: "error", specRef: "SPEC.md §5.3", summary: "end must be reachable from start in every scope" },

  // §5.4 Automations
  "OFS-5.4-stage-overrides": { severity: "error", specRef: "SPEC.md §5.4", summary: "A stage-targeted automation declares neither worker nor per-run overrides" },
  "OFS-5.4-stage-without-blueprint": { severity: "error", specRef: "SPEC.md §5.4", summary: "Targeting a stage requires a blueprint in factory.yaml" },
  "OFS-5.4-stage-unknown": { severity: "error", specRef: "SPEC.md §5.4", summary: "Automation stage does not exist in the blueprint" },
  "OFS-5.4-worker-unknown": { severity: "error", specRef: "SPEC.md §5.4", summary: "Automation worker does not exist in workers/" },
  "OFS-5.4-schedule": { severity: "error", specRef: "SPEC.md §5.4", summary: "schedule triggers (schedule/cron_fired) declare schedule.cron; other triggers must not declare schedule" },
  "OFS-5.4-unnamed-schedules": { severity: "error", specRef: "SPEC.md §5.4", summary: "At most one inline schedule per automation may omit schedule.name" },

  // §5.5 Runners
  "OFS-5.5-platform": { severity: "error", specRef: "SPEC.md §5.5", summary: "Linux runners declare platform.linux.dockerImage and no platform.mac; macOS and Windows runners declare no other platform's block" },

  // §5.6 Webhooks
  "OFS-5.6-signature-scheme": { severity: "error", specRef: "SPEC.md §5.6", summary: "signatureScheme is required with authMode: signature and forbidden otherwise" },
  "OFS-5.6-delivery-id-header": { severity: "error", specRef: "SPEC.md §5.6", summary: "deliveryIdHeader must be a valid HTTP header name" },
  "OFS-5.6-delivery-id-credential": { severity: "error", specRef: "SPEC.md §5.6", summary: "deliveryIdHeader must not name a credential-bearing header" },

  // §5.7 Scorers
  "OFS-5.7-rubric-empty": { severity: "error", specRef: "SPEC.md §5.7", summary: "scorer.md body (the rubric) must not be empty" },
  "OFS-5.7-target": { severity: "error", specRef: "SPEC.md §5.7", summary: "A scorer targets exactly one of workers, stages or scopeMode: task" },
  "OFS-5.7-worker-unknown": { severity: "error", specRef: "SPEC.md §5.7", summary: "Scorer names a worker that does not exist" },
  "OFS-5.7-stage-without-blueprint": { severity: "error", specRef: "SPEC.md §5.7", summary: "A stage-targeted scorer requires a blueprint" },
  "OFS-5.7-stage-unknown": { severity: "error", specRef: "SPEC.md §5.7", summary: "Scorer names a stage that does not exist in the blueprint" },
  "OFS-5.7-name-duplicate": { severity: "error", specRef: "SPEC.md §5.7", summary: "Scorer name must be unique across the factory" },
  "OFS-5.7-label-duplicate": { severity: "error", specRef: "SPEC.md §5.7", summary: "Scorer label values must be unique" },
  "OFS-5.7-labels-span": { severity: "error", specRef: "SPEC.md §5.7", summary: "Labels must include at least one passing and one failing score" },

  // §5.8 Benchmarks
  "OFS-5.8-target": { severity: "error", specRef: "SPEC.md §5.8", summary: "A suite targets exactly one of worker, stage or scopeMode: task" },
  "OFS-5.8-name-duplicate": { severity: "error", specRef: "SPEC.md §5.8", summary: "Benchmark suite name must be unique across the factory" },
  "OFS-5.8-worker-unknown": { severity: "error", specRef: "SPEC.md §5.8", summary: "Suite worker does not exist in workers/" },
  "OFS-5.8-stage-without-blueprint": { severity: "error", specRef: "SPEC.md §5.8", summary: "A stage-targeted suite requires a blueprint" },
  "OFS-5.8-stage-unknown": { severity: "error", specRef: "SPEC.md §5.8", summary: "Suite stage does not exist in the blueprint" },
  "OFS-5.8-task-file-missing": { severity: "error", specRef: "SPEC.md §5.8", summary: "Task listed in suite.yaml has no tasks/<slug>.yaml file" },
  "OFS-5.8-task-unlisted": { severity: "error", specRef: "SPEC.md §5.8", summary: "Task file is not listed exactly once in suite.yaml tasks" },
  "OFS-5.8-configuration-duplicate": { severity: "error", specRef: "SPEC.md §5.8", summary: "Configuration names must be unique within a suite" },
  "OFS-5.8-configuration-worker-unknown": { severity: "error", specRef: "SPEC.md §5.8", summary: "Configuration overrides a worker that does not exist" },
  "OFS-5.8-commit-sha": { severity: "error", specRef: "SPEC.md §5.8", summary: "startingRepoRefs must pin a full 40-character commit SHA" },

  // Schema violations without a more specific code
  "OFS-SCHEMA": { severity: "error", specRef: "schemas/", summary: "Value does not match the resource's JSON Schema" },
} as const satisfies Record<string, CodeInfo>;

export type Code = keyof typeof CODES;

export function diag(
  code: Code,
  message: string,
  where: Pick<Diagnostic, "file" | "line" | "column" | "pointer"> = {},
  specRef?: string,
): Diagnostic {
  const info: CodeInfo = CODES[code];
  return { code, severity: info.severity, message, ...where, specRef: specRef ?? info.specRef };
}

/** Compares strings by code point, so ordering does not depend on the machine's locale. */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareDiagnostics(a: Diagnostic, b: Diagnostic): number {
  return (
    compareStrings(a.file ?? "", b.file ?? "") ||
    (a.line ?? 0) - (b.line ?? 0) ||
    (a.column ?? 0) - (b.column ?? 0) ||
    compareStrings(a.code, b.code)
  );
}
