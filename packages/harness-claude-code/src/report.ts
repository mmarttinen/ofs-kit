/**
 * How far a factory setting carried over to Claude Code:
 * - `approximate`: it has an effect, but not exactly the one OFS describes.
 * - `dropped`: it has no effect in the compiled configuration.
 * - `action`: it works only after you do something.
 */
export type FidelityLevel = "approximate" | "dropped" | "action";

export interface FidelityEntry {
  level: FidelityLevel;
  /** The OFS setting, for example `runner` or `blueprint.gates`. */
  setting: string;
  /** The workers it concerns; absent when it concerns the factory as a whole. */
  workers?: string[];
  message: string;
}

const LEVELS: FidelityLevel[] = ["dropped", "approximate", "action"];

/** Collects entries, merging the workers of those that say the same thing. */
export class FidelityReport {
  private readonly items = new Map<string, FidelityEntry>();

  add(level: FidelityLevel, setting: string, message: string, worker?: string): void {
    const key = JSON.stringify([level, setting, message, worker !== undefined]);
    const item = this.items.get(key);
    if (item) {
      if (worker !== undefined && !item.workers?.includes(worker)) item.workers?.push(worker);
    } else {
      this.items.set(key, { level, setting, ...(worker !== undefined ? { workers: [worker] } : {}), message });
    }
  }

  /** Reports the `x-*` keys of an object; ofs-kit defines none, so they never have an effect. */
  extensions(where: string, object: object, worker?: string): void {
    for (const key of Object.keys(object)) {
      if (key.startsWith("x-")) this.add("dropped", key, `The extension key ${key} on ${where} is ignored.`, worker);
    }
  }

  /** Every entry, what was dropped first. */
  entries(): FidelityEntry[] {
    return [...this.items.values()].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  }
}
