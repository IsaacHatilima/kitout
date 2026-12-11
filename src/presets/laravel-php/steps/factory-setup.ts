import type { Context } from '../../../context.js';
import { exec } from '../../../helpers/exec.js';
import { defineStep } from '../../../types.js';

/**
 * Runs the factory's `/factory setup` for a Laravel app, so `/factory <description>`
 * works straight after kitout. It does what the factory's AGENT.md asks of setup, with the
 * answers a Laravel app already gives: the factory's own `job init`, a checks.sh built
 * from the project's tools, the browser command, and the AGENTS.md / CLAUDE.md sections
 * every job agent reads. Only what the project is for and its users are left to fill in.
 * Nothing is committed: commit before the first run, since jobs branch from it.
 */

/** The kit's .gitignore lines that hide the installed skills, agents and instructions from job worktrees. */
const UNIGNORE: Record<string, string | null> = {
  '/.agents': null,
  '/.codex': null,
  '/.claude': '/.claude/settings.local.json',
  '/AGENTS.md': null,
  '/CLAUDE.md': null,
};

const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md'];
const START = '<!-- factory:start -->';
const END = '<!-- factory:end -->';
const PLACEHOLDER = 'has no checks yet';

/** Where the skills installer put the factory: .skills/ in a Laravel Boost project, else .ai/skills/. */
const factoryBin = (ctx: Context) =>
  ['.skills', '.ai/skills'].map((dir) => `${dir}/factory/bin`).find((bin) => ctx.exists(`${bin}/job`));

async function succeeds(ctx: Context, command: string, args: string[]): Promise<boolean> {
  try {
    await exec(command, args, { cwd: ctx.cwd });
    return true;
  } catch {
    return false;
  }
}

async function ignoredLines(ctx: Context): Promise<string[]> {
  if (!ctx.exists('.gitignore')) return [];
  const lines = (await ctx.read('.gitignore')).split('\n');
  return Object.keys(UNIGNORE).filter((line) => lines.includes(line));
}

/**
 * AGENTS.md and CLAUDE.md lines missing from .prettierignore, which Prettier and Vite+ read. The skills
 * installer owns a block in both files, so formatting them makes its next install see them as changed.
 */
async function unformattedMissing(ctx: Context): Promise<string[]> {
  if (!ctx.exists('.prettierignore')) return [];
  const lines = (await ctx.read('.prettierignore')).split('\n');
  return INSTRUCTION_FILES.map((file) => `/${file}`).filter((line) => !lines.includes(line));
}

async function env(ctx: Context, key: string): Promise<string | undefined> {
  for (const file of ['.env', '.env.example']) {
    if (!ctx.exists(file)) continue;
    const match = (await ctx.read(file)).match(new RegExp(`^${key}=(.*)$`, 'm'));
    if (match) return match[1]!.trim().replace(/^["']|["']$/g, '');
  }
  return undefined;
}

/** The commands checks.sh and AGENTS.md share, read from what the project actually has. */
async function commands(ctx: Context) {
  const pkg = ctx.exists('package.json') ? await ctx.readJson('package.json') : null;
  const scripts: Record<string, string> = pkg?.scripts ?? {};
  const npmInstall = ctx.exists('package-lock.json')
    ? 'npm ci --prefer-offline --no-audit --no-fund --loglevel=error'
    : 'npm install --no-audit --no-fund --loglevel=error';

  const install = ['composer install --no-interaction --no-progress --quiet', ...(pkg ? [npmInstall] : [])];
  const envSetup = '[ -f .env ] || { cp .env.example .env && php artisan key:generate --no-interaction --quiet; }';
  // Before the checks: the page tests need the Vite manifest, and Wayfinder generates the routes the types check reads.
  const build = scripts.build ? ['npm run build'] : [];

  const checks: string[] = [];
  if (await ctx.hasComposerPackage('laravel/pint')) checks.push('vendor/bin/pint --test');
  if (ctx.exists('phpstan.neon') || ctx.exists('phpstan.neon.dist')) checks.push('vendor/bin/phpstan analyse --no-progress');
  if (await ctx.hasComposerPackage('nunomaduro/phpinsights')) checks.push('php artisan insights --no-interaction');
  // Read-only npm checks only: a script that fixes or writes files would hide what it changed.
  for (const name of ['check', 'lint:check', 'format:check', 'types:check', 'types']) {
    if (scripts[name] && !/--fix|--write/.test(scripts[name])) checks.push(`npm run ${name}`);
  }
  checks.push('php artisan test');

  return { install, env: envSetup, build, checks };
}

async function checksScript(ctx: Context): Promise<string> {
  const { install, env, build, checks } = await commands(ctx);
  return [
    '#!/usr/bin/env bash',
    "# The project's checks. Exit 0 only when the branch is fit to review.",
    '#',
    "# The gate runs this with a job's worktree as the working directory and FACTORY_BASE",
    '# set to the base ref. Keep it non-interactive and read-only: no --fix, no --write.',
    "# Tests use the in-memory SQLite database phpunit.xml sets, never the .env database.",
    '# Written by kitout; edit it freely, kitout only writes it while it is the placeholder.',
    'set -euo pipefail',
    '',
    '# A fresh worktree has no dependencies, .env or built assets.',
    ...install,
    env,
    ...build,
    '',
    ...checks,
    '',
  ].join('\n');
}

async function section(ctx: Context, browser: string | undefined): Promise<string> {
  const { install, env: envSetup, build, checks } = await commands(ctx);
  const sqlite = (await env(ctx, 'DB_CONNECTION')) === 'sqlite';
  const proxied = await usesProxy(ctx);
  const existing = (paths: Record<string, string>) =>
    Object.entries(paths)
      .filter(([path]) => ctx.exists(path))
      .map(([, text]) => text);

  const hotSpots = existing({
    'app/Actions/Fortify': 'Fortify sign-in, registration, password reset, two-factor and passkeys (`app/Actions/Fortify`, `config/fortify.php`, `app/Http/Controllers/Settings`)',
    'app/Http/Requests': 'FormRequest `authorize()` methods and policies',
    routes: 'route middleware in `routes/`',
    'app/Repositories': 'queries and writes in `app/Repositories`',
    'app/Http/Middleware/HandleInertiaRequests.php': 'props sent to Inertia pages, including the shared props in `app/Http/Middleware/HandleInertiaRequests.php`',
  });
  const design = existing({
    'resources/css/app.css': 'Tailwind theme tokens in `resources/css/app.css`',
    'resources/js/components/ui': 'shared components in `resources/js/components/ui`',
    'resources/js/layouts': 'layouts in `resources/js/layouts`',
  });

  const fence = '```';
  const lines = [
    START,
    '## Setup',
    '',
    "A fresh checkout, a factory job's worktree included:",
    '',
    `${fence}bash`,
    ...install,
    envSetup.replace(' --quiet', ''),
    'touch database/database.sqlite && php artisan migrate --force',
    ...build,
    fence,
    '',
    'Start the app on a given port with `php artisan serve --port=<port>`. It serves the assets from `npm run build`, so rebuild after a frontend change.',
    '',
    '## Validation',
    '',
    '`bash factory/checks.sh` runs every check and is what the factory gates on:',
    '',
    ...checks.map((check) => `- \`${check}\``),
    '',
    "Tests use the in-memory SQLite database `phpunit.xml` sets, never the `.env` database. Don't export `DB_DATABASE` around a test run: it overrides `phpunit.xml`.",
    '',
  ];

  if (sqlite) {
    lines.push(
      '## Job database',
      '',
      "Each worktree has its own `database/database.sqlite`, so jobs never share one. `touch database/database.sqlite && php artisan migrate --force` in the worktree creates and migrates it, and `php artisan serve --port=<port>` starts the app against it. No command in a job may use another checkout's database. Tests run through `factory/checks.sh`.",
      '',
    );
  }

  if (proxied) {
    lines.push(
      '## Local proxy',
      '',
      `\`APP_URL\` is ${proxied}, served by a local proxy (Herd, Valet or Caddy) in front of the app. The app trusts it in \`bootstrap/app.php\` (\`trustProxies(at: ['127.0.0.1', '::1'])\`). A job's app runs on its own port, never behind the proxy, so check redirects with the headers the proxy would add: \`curl -si http://127.0.0.1:<port>/dashboard -H 'X-Forwarded-Proto: https' -H 'X-Forwarded-Host: ${new URL(proxied).host}'\`. The \`location\` header must be relative or start with \`https://${new URL(proxied).host}\`.`,
      '',
    );
  }

  if (browser) {
    lines.push(
      '## Browser checks',
      '',
      `Browser checks use \`${browser}\` with the browser session the job header names. Don't use editor or environment preview tools: other jobs share their tabs.`,
      '',
    );
  }

  lines.push(
    '## Software factory',
    '',
    '`/factory <description>` (`$factory <description>` in Codex) creates a local',
    'job and builds it through intake → spec → build → gate → review → documentation',
    '→ approval, one branch per job, delivered as a PR or a local merge. Confirmed review fixes pass through a teacher that',
    'records reusable lessons in `Knowledge/`; spec, build and review read relevant',
    'lessons first. `/factory run` resumes the local queue. Optional',
    '`/factory mitarbo <task-key>` reads one task through a connected Mitarbo tool.',
    'State is in `factory/jobs/` (gitignored). Checks:',
    '`factory/checks.sh`. Dashboard: `cd factory && python3 -m http.server`, then',
    'open http://localhost:8000/dashboard.html.',
    '',
    "Each job works in its own git worktree at `.worktrees/<job-id>` (gitignored).",
    "A tool run from the repository root that doesn't read `.gitignore` sees those",
    'copies too; exclude `.worktrees/` in its config.',
    '',
    '- What the project is for: <one line, so intake can tell what belongs>',
    `- Security hot spots: ${hotSpots.join('; ') || '<its auth, data access rules, payment and webhook code, where user input meets queries or HTML>'}`,
    `- Design system: ${design.join(', ') || '<where the design tokens, theme and shared components live>'}`,
    '- Users: <the kinds of users the app has>',
    '- A person must always see: changes to sign-in, registration or the Fortify features, migrations that drop or rename a table or column, and new Composer or npm dependencies',
    END,
  );
  return lines.join('\n') + '\n';
}

/** APP_URL when a local proxy serves the app (https, or a *.test / *.localhost domain), else undefined. */
async function usesProxy(ctx: Context): Promise<string | undefined> {
  const url = await env(ctx, 'APP_URL');
  if (!url) return undefined;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' || /\.(test|localhost)$/.test(hostname) ? url : undefined;
  } catch {
    return undefined;
  }
}

async function browserCommand(ctx: Context): Promise<string | undefined> {
  if (await succeeds(ctx, 'agent-browser', ['--version'])) return 'agent-browser';
  if (await succeeds(ctx, 'npx', ['--no-install', 'agent-browser', '--version'])) return 'npx --no-install agent-browser';
  return undefined;
}

export default defineStep({
  id: 'factory-setup',
  title: 'Setting up the factory',

  // Jobs branch from the base branch, so there must be one with a commit.
  preflight: async (ctx) =>
    (await succeeds(ctx, 'git', ['rev-parse', '--verify', '--quiet', 'HEAD'])) ||
    'the factory needs a git repository with a commit to branch jobs from. Commit the new project first ' +
      '(git init && git add -A && git commit -m "Initial"), then run kitout.',

  skip: async (ctx) => {
    if (!ctx.exists('factory/config.json') || !ctx.exists('factory/checks.sh')) return false;
    if (await ctx.fileContains('factory/checks.sh', PLACEHOLDER)) return false;
    if ((await ignoredLines(ctx)).length) return false;
    if ((await unformattedMissing(ctx)).length) return false;
    for (const file of INSTRUCTION_FILES) {
      if (ctx.exists(file) && !(await ctx.fileContains(file, '## Software factory'))) return false;
    }
    return 'already set up';
  },

  run: async (ctx) => {
    const bin = factoryBin(ctx);
    if (!bin && !ctx.dryRun) {
      throw new Error('The factory is not installed: run the skills step first (kitout apply laravel-php --only skills).');
    }

    // Job worktrees only have committed files, so the installed skills, agents and instructions must not be ignored.
    if ((await ignoredLines(ctx)).length) {
      const lines = (await ctx.read('.gitignore')).split('\n');
      const kept = lines.flatMap((line) => (line in UNIGNORE ? (UNIGNORE[line] ? [UNIGNORE[line]!] : []) : [line]));
      await ctx.write('.gitignore', kept.join('\n'));
    }

    // The factory's deterministic half: config.json, checks.sh, dashboard.html, ignores. Never overwrites config or checks.
    await ctx.run(`${bin ?? '<factory>/bin'}/job`, ['init']);

    const unformatted = await unformattedMissing(ctx);
    if (unformatted.length) {
      const current = await ctx.read('.prettierignore');
      await ctx.write('.prettierignore', `${current.replace(/\n*$/, '\n')}${unformatted.join('\n')}\n`);
    }

    if (!ctx.exists('factory/checks.sh') || (await ctx.fileContains('factory/checks.sh', PLACEHOLDER))) {
      await ctx.write('factory/checks.sh', await checksScript(ctx));
    }

    const browser = await browserCommand(ctx);
    if (browser && ctx.exists('factory/config.json')) await ctx.mergeJson('factory/config.json', { browser: { command: browser } });
    if (!browser) {
      ctx.note(
        "agent-browser isn't installed, so the factory's UI and UX reviewers can only read code: npm install -g agent-browser && agent-browser install",
      );
    }

    const proxied = await usesProxy(ctx);
    if (proxied && !(await ctx.fileContains('bootstrap/app.php', 'trustProxies'))) {
      await ctx.replaceInFile(
        'bootstrap/app.php',
        /(->withMiddleware\(function \(Middleware \$middleware\): void \{\n)/,
        "$1        $middleware->trustProxies(at: ['127.0.0.1', '::1']);\n\n",
      );
    }

    const block = await section(ctx, browser);
    const files = INSTRUCTION_FILES.filter((file) => ctx.exists(file));
    for (const file of files.length ? files : ['AGENTS.md']) {
      const current = ctx.exists(file) ? await ctx.read(file) : '';
      if (current.includes('## Software factory')) continue;
      await ctx.write(file, current ? `${current.replace(/\n*$/, '\n\n')}${block}` : block);
    }

    if ((await env(ctx, 'DB_CONNECTION')) !== 'sqlite') {
      ctx.note(
        "The app's database isn't SQLite, so jobs don't get their own database yet: run /factory setup in Claude Code to add one.",
      );
    }
    ctx.note('Fill in what the project is for and its users under "Software factory" in AGENTS.md and CLAUDE.md.');
    ctx.note('Commit before the first /factory run: jobs branch from the base branch.');
  },
});
