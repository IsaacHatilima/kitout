import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exec } from '../../../helpers/exec.js';
import { defineStep } from '../../../types.js';

/** Private repo, so SSH by default. Override with KITOUT_SKILLS_REPO (e.g. an HTTPS URL with a token). */
const REPO = process.env.KITOUT_SKILLS_REPO ?? 'git@github.com:IsaacHatilima/skills.git';

/** Installed alongside the laravel-php skills. */
const EXTRAS = ['planning-brainstorming', 'factory'];

/** One file per wanted item that shows it is installed, inside the skills folder. */
const MARKERS = ['laravel-php-architecture/SKILL.md', 'planning-brainstorming/SKILL.md', 'factory/AGENT.md'];

/**
 * Installs every laravel-php-* skill, plus planning-brainstorming and the factory, from the skills repo's default branch into this project
 * (.skills/ when the project uses Laravel Boost, otherwise .ai/skills/, plus the
 * "Installed skills" block in AGENTS.md and CLAUDE.md). The installer
 * adds the quality-* review skills itself. The names come from the installer's own --list,
 * so new laravel-php skills are picked up without changing this step.
 * The clone is temporary: the installer copies files, so it is deleted afterwards.
 */
export default defineStep({
  id: 'skills',
  title: 'Installing skills',

  // The installer uses .skills/ in a project that requires laravel/boost (Boost owns .ai/skills), else .ai/skills/.
  // Skipped only when everything is there; otherwise the installer adds what's missing and
  // leaves files that are already current alone.
  skip: (ctx) =>
    ['.skills', '.ai/skills'].some((dir) => MARKERS.every((marker) => ctx.exists(`${dir}/${marker}`))) &&
    'already installed',

  run: async (ctx) => {
    if (ctx.dryRun) {
      await ctx.run('git', ['clone', '--depth', '1', REPO, '<temp dir>']);
      await ctx.run('<temp dir>/install', ['--project', ctx.cwd, 'laravel-php-*', ...EXTRAS]);
      return;
    }

    const clone = await mkdtemp(join(tmpdir(), 'kitout-skills-'));
    try {
      await ctx.run('git', ['clone', '--depth', '1', '--quiet', REPO, clone]);

      const installer = join(clone, 'install');
      // Captured even with --verbose, because the names are read from it.
      const list = await exec(installer, ['--list'], { cwd: clone });
      const listed = list.split('\n').map((line) => line.trim().split(/\s+/)[0] ?? '');
      const names = listed.filter((name) => name.startsWith('laravel-php-'));
      if (names.length === 0) throw new Error('The skills installer listed no laravel-php-* skills.');
      const missing = EXTRAS.filter((name) => !listed.includes(name));
      if (missing.length) throw new Error(`The skills installer doesn't list: ${missing.join(', ')}`);

      await ctx.run(installer, ['--project', ctx.cwd, ...names, ...EXTRAS]);
    } finally {
      await rm(clone, { recursive: true, force: true });
    }
  },
});
