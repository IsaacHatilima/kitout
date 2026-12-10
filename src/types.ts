import type { Context } from './context.js';

/**
 * One unit of work in a preset, shown as a single line in the terminal:
 *
 *   ✔ Installing spatie/laravel-data
 */
export interface Step {
  /** Short kebab-case id, used with --only / --skip. */
  id: string;
  /** What the terminal shows while the step runs, e.g. "Updating Fortify actions". */
  title: string;
  /**
   * Return a reason string when the step should not run (already done, or not
   * applicable to this project). Return false/undefined to run it.
   * This is what makes re-running a preset safe.
   */
  skip?: (ctx: Context) => Promise<string | false | undefined> | string | false | undefined;
  /**
   * Checked for every selected step before the first step runs. Return a message to
   * refuse the whole run (e.g. a prerequisite the user must fix first), or true.
   */
  preflight?: (ctx: Context) => Promise<true | string> | true | string;
  /** Do the work. Throw to stop the run. */
  run: (ctx: Context) => Promise<void> | void;
}

export interface Preset {
  /** Name used on the command line: `kitout apply <name>`. */
  name: string;
  description: string;
  /**
   * Check the target project is the right kind before any step runs.
   * Return an error message to refuse, or true when it is fine.
   */
  check?: (ctx: Context) => Promise<true | string> | true | string;
  steps: Step[];
}

export const defineStep = (step: Step): Step => step;
export const definePreset = (preset: Preset): Preset => preset;
