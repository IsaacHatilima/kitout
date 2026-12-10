import { Context } from './context.js';
import { CommandError } from './helpers/exec.js';
import { c, StatusLine } from './helpers/output.js';
import type { Preset, Step } from './types.js';

export interface RunOptions {
  cwd: string;
  dryRun: boolean;
  verbose: boolean;
  only: string[];
  skip: string[];
}

/** Runs a preset's steps in order. Returns the process exit code. */
export async function runPreset(preset: Preset, options: RunOptions): Promise<number> {
  const ctx = new Context({ cwd: options.cwd, preset: preset.name, dryRun: options.dryRun, verbose: options.verbose });

  const unknown = [...options.only, ...options.skip].filter((id) => !preset.steps.some((s) => s.id === id));
  if (unknown.length) {
    console.error(c.red(`Unknown step(s) for ${preset.name}: ${unknown.join(', ')}`));
    console.error(`Run ${c.bold(`kitout list ${preset.name}`)} to see step ids.`);
    return 1;
  }

  if (preset.check) {
    const result = await preset.check(ctx);
    if (result !== true) {
      console.error(c.red(`Can't apply ${preset.name} here: ${result}`));
      return 1;
    }
  }

  const steps = preset.steps.filter(
    (s) => (options.only.length === 0 || options.only.includes(s.id)) && !options.skip.includes(s.id),
  );

  for (const step of steps) {
    const result = step.preflight ? await step.preflight(ctx) : true;
    if (result !== true) {
      console.error(c.red(`Can't apply ${preset.name} here: ${result}`));
      console.error(`Or leave that step out with ${c.bold(`--skip ${step.id}`)}.`);
      return 1;
    }
  }

  console.log(
    c.bold(`\nApplying ${preset.name}`) +
      c.dim(` to ${options.cwd}`) +
      (options.dryRun ? c.yellow(' [dry run — nothing will be changed]') : '') +
      '\n',
  );

  for (const [index, step] of steps.entries()) {
    const ok = await runStep(step, ctx, options);
    if (!ok) {
      console.log(
        `\n${c.red(`Stopped at step ${index + 1} of ${steps.length}.`)} Fix the problem and run the same command again; finished steps will be skipped.\n`,
      );
      return 1;
    }
  }

  console.log(c.green(`\n${options.dryRun ? 'Dry run finished' : 'Done'}.`) + '\n');
  if (ctx.notes.length) {
    console.log(c.bold('Next:'));
    for (const note of ctx.notes) console.log(`  • ${note}`);
    console.log('');
  }
  return 0;
}

async function runStep(step: Step, ctx: Context, options: RunOptions): Promise<boolean> {
  ctx.actions = [];
  const line = new StatusLine(step.title, !options.verbose).start();

  try {
    const skipReason = step.skip ? await step.skip(ctx) : false;
    if (skipReason) {
      line.skipped(skipReason);
      return true;
    }

    await step.run(ctx);
    line.done(options.dryRun && ctx.actions.length === 0 ? 'no changes' : undefined);
    if (options.dryRun || options.verbose) printActions(ctx.actions);
    return true;
  } catch (error) {
    line.failed();
    printActions(ctx.actions);
    printError(error);
    return false;
  }
}

function printActions(actions: string[]): void {
  for (const action of actions) console.log(c.dim(`    ${action}`));
}

function printError(error: unknown): void {
  if (error instanceof CommandError) {
    console.log(`\n  ${c.red(error.message)}`);
    if (error.output.trim()) {
      console.log(c.dim(indent(error.output.trimEnd(), '  │ ')));
    }
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  console.log(`\n  ${c.red(message)}`);
  if (process.env.KITOUT_DEBUG && error instanceof Error && error.stack) {
    console.log(c.dim(indent(error.stack, '  ')));
  }
}

const indent = (text: string, prefix: string) =>
  text
    .split('\n')
    .map((l) => prefix + l)
    .join('\n');
