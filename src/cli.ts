#!/usr/bin/env node
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { c } from './helpers/output.js';
import { findPreset, presets } from './presets/index.js';
import { runPreset } from './runner.js';

const HELP = `
${c.bold('kitout')} — apply your setup presets to a freshly created project

${c.bold('Usage')}
  kitout apply <preset> [options]   Run a preset's steps in the current project
  kitout list [preset]              List presets, or the steps of one preset

${c.bold('Options')}
  --dry-run          Show what would change without changing anything
  --only <step>      Run only this step (repeatable or comma-separated)
  --skip <step>      Skip this step (repeatable or comma-separated)
  --cwd <dir>        Project directory (default: current directory)
  -v, --verbose      Stream command output instead of hiding it
  -h, --help         Show this help
`;

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      'dry-run': { type: 'boolean', default: false },
      only: { type: 'string', multiple: true, default: [] },
      skip: { type: 'string', multiple: true, default: [] },
      cwd: { type: 'string' },
      verbose: { type: 'boolean', short: 'v', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  const [command, name] = positionals;

  if (values.help || !command) {
    console.log(HELP);
    return 0;
  }

  if (command === 'list') {
    if (name) {
      const preset = findPreset(name);
      if (!preset) return unknownPreset(name);
      console.log(`\n${c.bold(preset.name)} ${c.dim('— ' + preset.description)}\n`);
      for (const step of preset.steps) console.log(`  ${c.cyan(step.id.padEnd(24))} ${step.title}`);
      console.log();
      return 0;
    }
    console.log();
    for (const preset of presets) console.log(`  ${c.cyan(preset.name.padEnd(16))} ${preset.description}`);
    console.log();
    return 0;
  }

  if (command === 'apply') {
    if (!name) {
      console.error(c.red('Which preset? e.g. kitout apply laravel-php'));
      return 1;
    }
    const preset = findPreset(name);
    if (!preset) return unknownPreset(name);

    const split = (list: string[]) => list.flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);
    return runPreset(preset, {
      cwd: resolve(values.cwd ?? process.cwd()),
      dryRun: values['dry-run'],
      verbose: values.verbose,
      only: split(values.only),
      skip: split(values.skip),
    });
  }

  console.error(c.red(`Unknown command: ${command}`));
  console.log(HELP);
  return 1;
}

function unknownPreset(name: string): number {
  console.error(c.red(`Unknown preset: ${name}`));
  console.error(`Available: ${presets.map((p) => p.name).join(', ')}`);
  return 1;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    console.error(c.red(error instanceof Error ? error.message : String(error)));
    process.exit(1);
  },
);
