import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Context } from '../../../context.js';
import { exec } from '../../../helpers/exec.js';
import { defineStep } from '../../../types.js';

/** Private repo, so SSH by default. Override with KITOUT_SKILLS_REPO (e.g. an HTTPS URL with a token). */
const REPO = process.env.KITOUT_SKILLS_REPO ?? 'git@github.com:IsaacHatilima/skills.git';

const BRAINSTORMING = 'planning-brainstorming';
const EXTRAS = [BRAINSTORMING, 'factory'];
const MARKERS = ['laravel-php-architecture/SKILL.md', `${BRAINSTORMING}/SKILL.md`, 'factory/AGENT.md'];
const COMMANDS = [`.agents/skills/${BRAINSTORMING}`, `.claude/skills/${BRAINSTORMING}`];

function installedDir(ctx: Context) {
  return ['.skills', '.ai/skills'].find((dir) => MARKERS.every((marker) => ctx.exists(`${dir}/${marker}`)));
}

/** Install every laravel-php-* skill the repository offers, plus brainstorming and the factory. */
async function installSkills(ctx: Context): Promise<string> {
  if (ctx.dryRun) {
    await ctx.run('git', ['clone', '--depth', '1', REPO, '<temp dir>']);
    await ctx.run('<temp dir>/install', ['--project', ctx.cwd, 'laravel-php-*', ...EXTRAS]);
    // Boost owns .ai/skills, so the installer uses .skills in Boost projects.
    return (await ctx.hasComposerPackage('laravel/boost')) ? '.skills' : '.ai/skills';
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
    const dir = installedDir(ctx);
    if (!dir) throw new Error('The skills installer finished without installing the expected skills in .skills or .ai/skills.');
    return dir;
  } finally {
    await rm(clone, { recursive: true, force: true });
  }
}

export default defineStep({
  id: 'skills',
  title: 'Installing skills',

  skip: (ctx) =>
    installedDir(ctx) && COMMANDS.every((dir) => ctx.exists(`${dir}/SKILL.md`)) && 'already installed',

  run: async (ctx) => {
    // The installer registers only the factory as a command. Older projects already
    // have the brainstorming skill and can register it without cloning the repo again.
    const dir = installedDir(ctx) ?? (await installSkills(ctx));
    for (const command of COMMANDS) {
      if (!ctx.exists(`${command}/SKILL.md`)) await ctx.linkDirectory(`${dir}/${BRAINSTORMING}`, command);
    }
  },
});
