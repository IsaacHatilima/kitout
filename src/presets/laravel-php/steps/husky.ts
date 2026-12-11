import type { Context } from '../../../context.js';
import { exec } from '../../../helpers/exec.js';
import { defineStep } from '../../../types.js';

const INSTALLER = '.husky/install.mjs';
const PREPARE = `node ${INSTALLER}`;
const HOOK = '.husky/pre-commit';
const CHECK = 'composer test:husky';
const CHECK_LINE = /^composer test:husky\r?$/m;
const HUSKY_MANIFEST = 'node_modules/husky/package.json';

const FACTORY_SETUP_FILES = {
  'factory/checks.sh': '# Written by kitout;',
  'AGENTS.md': '<!-- factory:start -->\n## Setup',
  'CLAUDE.md': '<!-- factory:start -->\n## Setup',
};
const FACTORY_NPM_INSTALL = /^npm (?:ci --prefer-offline|install) --no-audit --no-fund --loglevel=error$/m;

const COMPOSER_SCRIPTS = {
  insights: ['@php artisan insights'],
  'test:husky': [
    'Composer\\Config::disableProcessTimeout',
    'npm run check',
    'npm run types:check',
    '@php artisan config:clear --ansi',
    '@lint:check',
    '@types:check',
    '@insights',
  ],
  test: ['@test:husky', '@php artisan test'],
};

function prepareScript(current: string = ''): string {
  if (!current.trim() || /^husky(?: install)?$/.test(current.trim())) return PREPARE;
  if (current.split('&&').some((command) => command.trim() === PREPARE)) return current;
  return `${current} && ${PREPARE}`;
}

function composerScripts(current: Record<string, unknown> = {}) {
  const scripts = { ...current, ...COMPOSER_SCRIPTS };
  const setup = current.setup;
  if (Array.isArray(setup) && setup.includes('npm install') && !setup.includes(PREPARE)) {
    return { ...scripts, setup: setup.flatMap((command) => command === 'npm install' ? [command, PREPARE] : [command]) };
  }
  return scripts;
}

/** The starter kit disables npm lifecycle scripts. Run the installer explicitly in Kitout's factory setup. */
async function factorySetupUpdates(ctx: Context): Promise<[string, string][]> {
  const updates: [string, string][] = [];
  for (const [file, marker] of Object.entries(FACTORY_SETUP_FILES)) {
    if (!ctx.exists(file)) continue;
    const contents = await ctx.read(file);
    const start = contents.indexOf(marker);
    if (start === -1) continue;
    const end = file === 'factory/checks.sh' ? contents.length : contents.indexOf('<!-- factory:end -->', start);
    if (end === -1) continue;
    const section = contents.slice(start, end);
    if (FACTORY_NPM_INSTALL.test(section) && !section.includes(PREPARE)) {
      const updated = section.replace(FACTORY_NPM_INSTALL, `$&\n${PREPARE}`);
      updates.push([file, contents.slice(0, start) + updated + contents.slice(end)]);
    }
  }
  return updates;
}

async function hookInstalled(ctx: Context): Promise<boolean> {
  if (!ctx.exists('.git')) return true;
  if (!ctx.exists('.husky/_/pre-commit')) return false;
  const path = await exec('git', ['config', '--get', 'core.hooksPath'], { cwd: ctx.cwd }).catch(() => '');
  return path.trim() === '.husky/_';
}

async function huskyInstalled(ctx: Context): Promise<boolean> {
  if (!ctx.exists(HUSKY_MANIFEST) || !(await ctx.hasNpmPackage('husky'))) return false;
  const { version } = await ctx.readJson<{ version: string }>(HUSKY_MANIFEST);
  return version.startsWith('9.');
}

export default defineStep({
  id: 'husky',
  title: 'Setting up Husky pre-commit checks',

  skip: async (ctx) => {
    if (!ctx.exists('package.json')) return 'no package.json';

    const npm = await ctx.readJson('package.json');
    const composer = await ctx.composerJson();
    const missing = [
      ...['check', 'types:check'].filter((name) => !npm.scripts?.[name]).map((name) => `npm run ${name}`),
      ...['lint:check', 'types:check'].filter((name) => !composer.scripts?.[name]).map((name) => `composer ${name}`),
    ];
    if (missing.length) return `missing checks: ${missing.join(', ')}`;
    if (!ctx.dryRun && !(await ctx.hasComposerPackage('nunomaduro/phpinsights'))) return 'PHP Insights is missing';

    const composerReady = JSON.stringify(composer.scripts) === JSON.stringify(composerScripts(composer.scripts));
    const prepareReady = npm.scripts.prepare === prepareScript(npm.scripts.prepare);
    const installerReady = ctx.exists(INSTALLER) && (await ctx.read(INSTALLER)) === (await ctx.readStub('husky', INSTALLER));
    const hookReady = await ctx.fileContains(HOOK, CHECK_LINE);
    return (
      composerReady && prepareReady && installerReady && hookReady &&
      (await huskyInstalled(ctx)) && (await hookInstalled(ctx)) &&
      (await factorySetupUpdates(ctx)).length === 0 && 'already set up'
    );
  },

  run: async (ctx) => {
    await ctx.copyStubsSafely('husky');
    if (!(await huskyInstalled(ctx))) {
      await ctx.npmInstall('husky@^9.1.7', { dev: true });
    }

    const composer = await ctx.composerJson();
    await ctx.writeJson('composer.json', { ...composer, scripts: composerScripts(composer.scripts) });

    const hook = ctx.exists(HOOK) ? await ctx.read(HOOK) : '';
    if (!CHECK_LINE.test(hook)) {
      const shebang = hook.match(/^#![^\n]*\n/)?.[0] ?? '';
      await ctx.write(HOOK, `${shebang}${CHECK}\n${hook.slice(shebang.length)}`);
    }

    const npm = await ctx.readJson('package.json');
    await ctx.mergeJson('package.json', { scripts: { prepare: prepareScript(npm.scripts?.prepare) } });
    for (const [file, contents] of await factorySetupUpdates(ctx)) {
      await ctx.write(file, contents);
    }
    await ctx.run('node', [INSTALLER]);
  },
});
