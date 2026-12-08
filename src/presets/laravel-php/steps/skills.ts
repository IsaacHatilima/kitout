import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exec } from '../../../helpers/exec.js';
import { defineStep } from '../../../types.js';

/** Private repo, so SSH by default. Override with KITOUT_SKILLS_REPO (e.g. an HTTPS URL with a token). */
const REPO = process.env.KITOUT_SKILLS_REPO ?? 'git@github.com:IsaacHatilima/skills.git';

/**
 * Installs every laravel-php-* skill from the skills repo's default branch into this project
 * (.skills/ when the project uses Laravel Boost, otherwise .ai/skills/, plus the
 * "Installed skills" block in AGENTS.md and CLAUDE.md). The installer
 * adds the quality-* review skills itself. The names come from the installer's own --list,
 * so new laravel-php skills are picked up without changing this step.
 * The clone is temporary: the installer copies files, so it is deleted afterwards.
 */
export default defineStep({
  id: 'skills',
  title: 'Installing laravel-php skills',

  // The installer uses .skills/ in a project that requires laravel/boost (Boost owns .ai/skills), else .ai/skills/.
  skip: (ctx) =>
    ['.skills', '.ai/skills'].some((dir) => ctx.exists(`${dir}/laravel-php-architecture/SKILL.md`)) && 'already installed',

  run: async (ctx) => {
    if (ctx.dryRun) {
      await ctx.run('git', ['clone', '--depth', '1', REPO, '<temp dir>']);
      await ctx.run('<temp dir>/install', ['--project', ctx.cwd, 'laravel-php-*']);
      return;
    }

    const clone = await mkdtemp(join(tmpdir(), 'kitout-skills-'));
    try {
      await ctx.run('git', ['clone', '--depth', '1', '--quiet', REPO, clone]);

      const installer = join(clone, 'install');
      // Captured even with --verbose, because the names are read from it.
      const list = await exec(installer, ['--list'], { cwd: clone });
      const names = list
        .split('\n')
        .map((line) => line.trim().split(/\s+/)[0])
        .filter((name) => name?.startsWith('laravel-php-'));
      if (names.length === 0) throw new Error('The skills installer listed no laravel-php-* skills.');

      await ctx.run(installer, ['--project', ctx.cwd, ...names]);
    } finally {
      await rm(clone, { recursive: true, force: true });
    }
  },
});
