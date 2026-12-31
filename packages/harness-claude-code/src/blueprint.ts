import { readStagePrompt, type Blueprint, type BlueprintEdges, type BlueprintStage, type BlueprintStart, type ResolvedFactory } from "@ofs-kit/core";
import type { FidelityReport } from "./report.js";

/** By default, Claude Code withholds the Agent tool from subagents this many layers below the main session. */
const MAX_SUBAGENT_DEPTH = 3;

/** A blueprint scope: the root, or a stage that has stages of its own. */
interface Scope {
  /** The stage's name and definition; undefined for the root. */
  stage?: { name: string; data: BlueprintStage };
  driver: string;
  start: BlueprintStart;
  stages: [string, BlueprintStage][];
}

export interface BlueprintPlan {
  /** Generated Markdown to append to each worker's prompt. */
  sections: Map<string, string>;
  /** Workers that dispatch another worker for at least one stage. */
  dispatchers: Set<string>;
}

/** Indents every line after the first, so multi-line text stays inside its list item. */
const inItem = (text: string, indent = "  ") => text.trim().replace(/\n(?!\n)/g, `\n${indent}`);

function edgeList(edges: BlueprintEdges, indent: string): string {
  const name = (stage: string) => (stage === "end" ? "**end**" : `\`${stage}\``);
  if (typeof edges === "string") return ` ${name(edges)}`;
  return edges.map((e, i) => `\n${indent}${i + 1}. ${name(e.stage)}, when: ${inItem(e.when, `${indent}   `)}`).join("");
}

function hasNestedGates(stage: BlueprintStage): boolean {
  return Object.values(stage.stages ?? {}).some((s) => s.gates !== undefined || hasNestedGates(s));
}

function rules(scope: Scope): string {
  const nested = scope.stage !== undefined;
  const others = scope.stages.some(([, s]) => s.worker !== scope.driver);
  const own = scope.stages.some(([, s]) => s.worker === scope.driver);
  const gates = scope.stages.some(([, s]) => s.gates !== undefined);
  const relays = scope.stages.some(([, s]) => hasNestedGates(s));

  const run = ["**Run the stage.**"];
  if (others) {
    run.push(
      "When another worker runs it, call the Agent tool with that worker as `subagent_type`.",
      "Begin the message with \"Run the stage `<name>`.\" and then give it everything the stage's inputs ask for: it cannot see this conversation, but it already has the stage's instructions.",
      "Wait for its result before you go on (set `run_in_background: false` if the tool has that option).",
    );
  }
  if (own) run.push("When you run it yourself, follow its instructions in its own section further down.");

  const steps = [run.join(" ")];
  if (gates) {
    steps.push(
      nested
        ? "**Open its gates**, in the order listed. A gate is a decision only a person can make, and you cannot reach one: stop and return which gate is open, what it asks, and everything a person needs to decide. You will be resumed with the answer. Never answer a gate yourself."
        : "**Open its gates**, in the order listed. A gate is a decision only a person can make: present what the gate asks for, then end your turn and wait for the answer, even if nobody seems to be there. Never answer a gate yourself.",
    );
  }
  if (relays) {
    steps.push(
      nested
        ? "**Pass on open gates.** If a worker comes back with an open gate, return it the same way. When you are resumed with the answer, resume that same worker with it (the SendMessage tool, addressed to its agent ID)."
        : "**Handle gates that workers bring back.** If a worker comes back with an open gate, put it to the person and wait, then resume that same worker with the answer (the SendMessage tool, addressed to its agent ID).",
    );
  }
  steps.push(
    "**Choose what comes next** from the stage's \"Next\" list: the first entry whose condition holds, judged by the stage's outputs" +
      (gates || relays ? " and the gate answers" : "") +
      ". Say which one you chose and why. If none holds, stop and say so instead of picking one.",
    nested ? "**On `end`, stop** and return this stage's outputs." : "**On `end`, stop:** the work is done.",
  );
  return steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
}

function scopeSection(scope: Scope, agents: ReadonlyMap<string, string>): string {
  const { stage } = scope;
  const lines = [
    stage ? `# Driving the stage \`${stage.name}\`` : "# Driving the blueprint",
    "",
    stage
      ? `When you are asked to run the stage \`${stage.name}\`, you drive it: it is made of the stages below.`
      : "Work handed to you goes through the stages below.",
  ];
  if (stage?.data.description) lines.push("", stage.data.description.trim());
  if (stage?.data.inputs) lines.push("", `- **Inputs you are given:** ${inItem(stage.data.inputs)}`);
  if (stage?.data.outputs) lines.push(...(stage.data.inputs ? [] : [""]), `- **Outputs to return:** ${inItem(stage.data.outputs)}`);
  lines.push("", "Take one stage at a time:", "", rules(scope), "", `**Start:**${edgeList(scope.start.to, "")}`);

  for (const [name, s] of scope.stages) {
    const label = s.displayName ? ` (${s.displayName})` : "";
    lines.push("", `## \`${name}\`${label}: run by ${s.worker === scope.driver ? "you" : `\`${agents.get(s.worker)!}\``}`, "");
    if (s.description) lines.push(s.description.trim(), "");
    if (s.inputs) lines.push(`- **Inputs:** ${inItem(s.inputs)}`);
    if (s.outputs) lines.push(`- **Outputs:** ${inItem(s.outputs)}`);
    for (const [gate, g] of Object.entries(s.gates ?? {})) {
      lines.push(
        `- **Gate \`${gate}\`** opens ${g.when ? `when: ${inItem(g.when)}` : "every time the stage finishes."}`,
        `  - Ask: ${inItem(g.prompt, "    ")}`,
        `  - Answers to expect: ${inItem(g.outputs, "    ")}`,
      );
    }
    lines.push(`- **Next:**${edgeList(s.to, "  ")}`);
  }
  return lines.join("\n");
}

function leafSection(name: string, stage: BlueprintStage, inline: boolean, prompt: string): string {
  const lines = [
    `# Stage \`${name}\``,
    "",
    inline ? `Your instructions for the stage \`${name}\`, which you run yourself.` : `Follow these instructions when you are asked to run the stage \`${name}\`.`,
    "",
  ];
  if (stage.inputs && !inline) lines.push(`- **Inputs you are given:** ${inItem(stage.inputs)}`);
  if (stage.outputs && !inline) lines.push(`- **Outputs to return:** ${inItem(stage.outputs)}`);
  if (lines.at(-1) !== "") lines.push("");
  lines.push(prompt.trim());
  return lines.join("\n");
}

/**
 * Writes the blueprint out as instructions: each scope goes to the worker
 * that drives it, and each leaf stage's prompt to the worker that runs it.
 */
export async function planBlueprint(factory: ResolvedFactory, blueprint: Blueprint, agents: ReadonlyMap<string, string>, report: FidelityReport): Promise<BlueprintPlan> {
  const parts = new Map<string, { drives: string[]; runs: string[] }>();
  const partsOf = (worker: string) => {
    let p = parts.get(worker);
    if (!p) parts.set(worker, (p = { drives: [], runs: [] }));
    return p;
  };
  const dispatchers = new Set<string>();
  const extensions = (where: string, ...objects: (object | string | undefined)[]) => {
    for (const o of objects) if (typeof o === "object") report.extensions(where, o);
  };
  const edges = (to: BlueprintEdges) => (typeof to === "string" ? [] : to);

  report.add("approximate", "blueprint", "Workers follow the blueprint as written instructions; nothing enforces its stages, transitions or round limits.");

  let deepest = 0;
  const visit = async (scope: Scope, depth: number): Promise<void> => {
    partsOf(scope.driver).drives.push(scopeSection(scope, agents));
    for (const [name, stage] of scope.stages) {
      const inline = stage.worker === scope.driver;
      const stageDepth = inline ? depth : depth + 1;
      if (!inline) {
        dispatchers.add(scope.driver);
        deepest = Math.max(deepest, stageDepth);
        if (stageDepth > MAX_SUBAGENT_DEPTH) {
          report.add("dropped", "blueprint", `Stage ${name} is nested too deep: Claude Code lets workers start other workers only ${MAX_SUBAGENT_DEPTH} layers down, so ${scope.driver} cannot dispatch it.`);
        }
      }
      if (stage.gates) {
        report.add("approximate", "blueprint.gates", "Gates are instructions to stop and ask you; nothing prevents a worker from going past one.");
        if (scope.stage) report.add("approximate", "blueprint.gates", `Only the main session can ask you, so the gates of stage ${name} are passed up to it by ${scope.driver}.`);
      }
      extensions(`blueprint stage ${name}`, stage, stage.prompt, stage.start, ...Object.values(stage.gates ?? {}), ...edges(stage.to), ...edges(stage.start?.to ?? "end"));
      if (stage.stages) {
        await visit({ stage: { name, data: stage }, driver: stage.worker, start: stage.start, stages: Object.entries(stage.stages) }, stageDepth);
      } else {
        partsOf(stage.worker).runs.push(leafSection(name, stage, inline, await readStagePrompt(factory.root, stage.prompt)));
      }
    }
  };
  extensions("the blueprint", blueprint, blueprint.start, ...edges(blueprint.start.to));
  await visit({ driver: blueprint.worker, start: blueprint.start, stages: Object.entries(blueprint.stages) }, 0);
  if (deepest > 1) {
    const needed = Math.min(deepest, MAX_SUBAGENT_DEPTH);
    report.add("action", "blueprint", `Workers start other workers here, ${needed} layers deep. Claude Code allows ${MAX_SUBAGENT_DEPTH} by default; if CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH is set, it must be at least ${needed}.`);
  }

  return {
    sections: new Map([...parts].map(([worker, p]) => [worker, [...p.drives, ...p.runs].join("\n\n")])),
    dispatchers,
  };
}
