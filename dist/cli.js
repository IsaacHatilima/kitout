#!/usr/bin/env node

// src/cli.ts
import { resolve as resolve2 } from "node:path";
import { parseArgs } from "node:util";

// src/helpers/output.ts
var tty = process.stdout.isTTY && !process.env.NO_COLOR;
var paint = (code) => (text) => tty ? `\x1B[${code}m${text}\x1B[0m` : text;
var c = {
  green: paint(32),
  red: paint(31),
  yellow: paint(33),
  cyan: paint(36),
  dim: paint(2),
  bold: paint(1)
};
var FRAMES = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
var StatusLine = class {
  /** @param animate false when the step's own output will be streamed (--verbose). */
  constructor(title, animate = true) {
    this.title = title;
    this.animate = animate;
  }
  title;
  animate;
  timer;
  frame = 0;
  start() {
    if (!this.animate) {
      process.stdout.write(`${c.cyan("\u2026")} ${this.title}
`);
      return this;
    }
    if (!tty) return this;
    this.draw(c.cyan(FRAMES[0]));
    this.timer = setInterval(() => {
      this.frame = (this.frame + 1) % FRAMES.length;
      this.draw(c.cyan(FRAMES[this.frame]));
    }, 80);
    return this;
  }
  /** Temporarily clear the line so streamed (verbose) output isn't mangled. */
  pause() {
    this.stopTimer();
    if (tty) process.stdout.write("\r\x1B[2K");
  }
  done(note) {
    this.finish(c.green("\u2714"), this.title + (note ? c.dim(` (${note})`) : ""));
  }
  skipped(reason) {
    this.finish(c.dim("\u2013"), c.dim(`${this.title} \u2014 skipped: ${reason}`));
  }
  failed() {
    this.finish(c.red("\u2716"), c.red(this.title));
  }
  finish(symbol, text) {
    this.stopTimer();
    if (tty) process.stdout.write("\r\x1B[2K");
    process.stdout.write(`${symbol} ${text}
`);
  }
  draw(symbol) {
    process.stdout.write(`\r\x1B[2K${symbol} ${this.title}`);
  }
  stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = void 0;
  }
};

// src/types.ts
var defineStep = (step) => step;
var definePreset = (preset) => preset;

// src/presets/laravel-php/steps/app-service-provider.ts
var FILE = "app/Providers/AppServiceProvider.php";
var PIECES = [
  {
    method: "configureModels",
    imports: ["Illuminate\\Database\\Eloquent\\Model"],
    body: `
    /**
     * Outside production, lazy loading, reading an unselected attribute and
     * filling a non-fillable attribute all throw, so they get fixed at the source.
     */
    protected function configureModels(): void
    {
        if (! app()->isProduction()) {
            Model::shouldBeStrict();
        }
    }
`
  },
  {
    method: "configureQueryBudget",
    imports: [
      "Illuminate\\Database\\Connection",
      "Illuminate\\Database\\Events\\QueryExecuted",
      "Illuminate\\Support\\Facades\\DB",
      "Illuminate\\Support\\Facades\\Log"
    ],
    body: `
    /**
     * Log a warning once a request's (or queued job's) total SQL time passes 300 ms.
     */
    protected function configureQueryBudget(): void
    {
        DB::whenQueryingForLongerThan(
            300,
            static function (Connection $db, QueryExecuted $query): void {
                Log::warning('SQL time exceeded the request budget', [
                    'route' => request()->route()?->getName(),
                    'total_ms' => round($db->totalQueryDuration(), 1),
                    'last_query_ms' => $query->time,
                ]);
            },
        );
    }
`
  },
  {
    method: "configureUrls",
    imports: ["Illuminate\\Support\\Facades\\URL"],
    body: `
    /**
     * Generated URLs (emails, redirects, signed links) use https in production,
     * even behind a proxy that talks plain http to the app.
     */
    protected function configureUrls(): void
    {
        URL::forceHttps(app()->isProduction());
    }
`
  },
  {
    method: "configureHttp",
    imports: ["Illuminate\\Support\\Facades\\Http"],
    body: `
    /**
     * In tests, an HTTP call without a matching Http::fake() fails instead of going out.
     */
    protected function configureHttp(): void
    {
        Http::preventStrayRequests(app()->runningUnitTests());
    }
`
  },
  {
    method: "configureVite",
    imports: ["Illuminate\\Support\\Facades\\Vite"],
    body: `
    /**
     * After the first page loads, the browser prefetches the other pages' assets.
     */
    protected function configureVite(): void
    {
        Vite::useAggressivePrefetching();
    }
`
  }
];
var missingPieces = async (ctx) => {
  const missing = [];
  for (const piece of PIECES) {
    if (!await ctx.fileContains(FILE, `function ${piece.method}()`)) missing.push(piece);
  }
  return missing;
};
var CONTRACT_CALLS = /\$this->app->(isProduction|runningUnitTests)\(\)/g;
var app_service_provider_default = defineStep({
  id: "app-service-provider",
  title: "Configuring AppServiceProvider",
  skip: async (ctx) => {
    if (!ctx.exists(FILE)) return `no ${FILE}`;
    const outdated = await ctx.fileContains(FILE, new RegExp(CONTRACT_CALLS.source));
    return (await missingPieces(ctx)).length === 0 && !outdated && "already done";
  },
  run: async (ctx) => {
    await ctx.replaceInFile(FILE, CONTRACT_CALLS, "app()->$1()", { optional: true });
    const missing = await missingPieces(ctx);
    if (missing.length === 0) return;
    await ctx.addPhpImports(FILE, missing.flatMap((piece) => piece.imports));
    const contents = await ctx.read(FILE);
    const boot = contents.match(/(public function boot\(\): void\s*\{\n)([\s\S]*?)(\n    \})/);
    if (!boot) throw new Error(`Could not find boot(): void in ${FILE}`);
    const body = boot[2].trim() === "//" ? "" : boot[2] + "\n";
    const calls = missing.map((piece) => `        $this->${piece.method}();`).join("\n");
    await ctx.write(FILE, contents.replace(boot[0], () => `${boot[1]}${body}${calls}${boot[3]}`));
    const methods = missing.map((piece) => piece.body).join("");
    await ctx.replaceInFile(FILE, /\n}\s*$/, `
${methods}}
`);
  }
});

// src/helpers/exec.ts
import { spawn } from "node:child_process";
var CommandError = class extends Error {
  constructor(command, exitCode, output) {
    super(`Command failed (exit ${exitCode ?? "signal"}): ${command}`);
    this.command = command;
    this.exitCode = exitCode;
    this.output = output;
  }
  command;
  exitCode;
  output;
};
function exec(command, args, options = {}) {
  const display = [command, ...args].join(" ");
  return new Promise((resolve3, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      stdio: options.verbose ? ["ignore", "inherit", "inherit"] : ["ignore", "pipe", "pipe"]
    });
    let output = "";
    child.stdout?.on("data", (chunk) => output += chunk);
    child.stderr?.on("data", (chunk) => output += chunk);
    child.on("error", (error) => reject(new CommandError(display, null, error.message)));
    child.on("close", (code) => {
      if (code === 0) resolve3(output);
      else reject(new CommandError(display, code, output));
    });
  });
}

// src/presets/laravel-php/steps/factory-setup.ts
var UNIGNORE = {
  "/.agents": null,
  "/.codex": null,
  "/.claude": "/.claude/settings.local.json",
  "/AGENTS.md": null,
  "/CLAUDE.md": null
};
var INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"];
var START = "<!-- factory:start -->";
var END = "<!-- factory:end -->";
var PLACEHOLDER = "has no checks yet";
var factoryBin = (ctx) => [".skills", ".ai/skills"].map((dir) => `${dir}/factory/bin`).find((bin) => ctx.exists(`${bin}/job`));
async function succeeds(ctx, command, args) {
  try {
    await exec(command, args, { cwd: ctx.cwd });
    return true;
  } catch {
    return false;
  }
}
async function ignoredLines(ctx) {
  if (!ctx.exists(".gitignore")) return [];
  const lines = (await ctx.read(".gitignore")).split("\n");
  return Object.keys(UNIGNORE).filter((line) => lines.includes(line));
}
async function unformattedMissing(ctx) {
  if (!ctx.exists(".prettierignore")) return [];
  const lines = (await ctx.read(".prettierignore")).split("\n");
  return INSTRUCTION_FILES.map((file) => `/${file}`).filter((line) => !lines.includes(line));
}
async function env(ctx, key) {
  for (const file of [".env", ".env.example"]) {
    if (!ctx.exists(file)) continue;
    const match = (await ctx.read(file)).match(new RegExp(`^${key}=(.*)$`, "m"));
    if (match) return match[1].trim().replace(/^["']|["']$/g, "");
  }
  return void 0;
}
async function commands(ctx) {
  const pkg = ctx.exists("package.json") ? await ctx.readJson("package.json") : null;
  const scripts = pkg?.scripts ?? {};
  const npmInstall = ctx.exists("package-lock.json") ? "npm ci --prefer-offline --no-audit --no-fund --loglevel=error" : "npm install --no-audit --no-fund --loglevel=error";
  const install = ["composer install --no-interaction --no-progress --quiet", ...pkg ? [npmInstall] : []];
  const envSetup = "[ -f .env ] || { cp .env.example .env && php artisan key:generate --no-interaction --quiet; }";
  const build = scripts.build ? ["npm run build"] : [];
  const checks = [];
  if (await ctx.hasComposerPackage("laravel/pint")) checks.push("vendor/bin/pint --test");
  if (ctx.exists("phpstan.neon") || ctx.exists("phpstan.neon.dist")) checks.push("vendor/bin/phpstan analyse --no-progress");
  if (await ctx.hasComposerPackage("nunomaduro/phpinsights")) checks.push("php artisan insights --no-interaction");
  for (const name of ["check", "lint:check", "format:check", "types:check", "types"]) {
    if (scripts[name] && !/--fix|--write/.test(scripts[name])) checks.push(`npm run ${name}`);
  }
  checks.push("php artisan test");
  return { install, env: envSetup, build, checks };
}
async function checksScript(ctx) {
  const { install, env: env2, build, checks } = await commands(ctx);
  return [
    "#!/usr/bin/env bash",
    "# The project's checks. Exit 0 only when the branch is fit to review.",
    "#",
    "# The gate runs this with a job's worktree as the working directory and FACTORY_BASE",
    "# set to the base ref. Keep it non-interactive and read-only: no --fix, no --write.",
    "# Tests use the in-memory SQLite database phpunit.xml sets, never the .env database.",
    "# Written by kitout; edit it freely, kitout only writes it while it is the placeholder.",
    "set -euo pipefail",
    "",
    "# A fresh worktree has no dependencies, .env or built assets.",
    ...install,
    env2,
    ...build,
    "",
    ...checks,
    ""
  ].join("\n");
}
async function section(ctx, browser) {
  const { install, env: envSetup, build, checks } = await commands(ctx);
  const sqlite = await env(ctx, "DB_CONNECTION") === "sqlite";
  const proxied = await usesProxy(ctx);
  const existing = (paths) => Object.entries(paths).filter(([path]) => ctx.exists(path)).map(([, text]) => text);
  const hotSpots = existing({
    "app/Actions/Fortify": "Fortify sign-in, registration, password reset, two-factor and passkeys (`app/Actions/Fortify`, `config/fortify.php`, `app/Http/Controllers/Settings`)",
    "app/Http/Requests": "FormRequest `authorize()` methods and policies",
    routes: "route middleware in `routes/`",
    "app/Repositories": "queries and writes in `app/Repositories`",
    "app/Http/Middleware/HandleInertiaRequests.php": "props sent to Inertia pages, including the shared props in `app/Http/Middleware/HandleInertiaRequests.php`"
  });
  const design = existing({
    "resources/css/app.css": "Tailwind theme tokens in `resources/css/app.css`",
    "resources/js/components/ui": "shared components in `resources/js/components/ui`",
    "resources/js/layouts": "layouts in `resources/js/layouts`"
  });
  const fence = "```";
  const lines = [
    START,
    "## Setup",
    "",
    "A fresh checkout, a factory job's worktree included:",
    "",
    `${fence}bash`,
    ...install,
    envSetup.replace(" --quiet", ""),
    "touch database/database.sqlite && php artisan migrate --force",
    ...build,
    fence,
    "",
    "Start the app on a given port with `php artisan serve --port=<port>`. It serves the assets from `npm run build`, so rebuild after a frontend change.",
    "",
    "## Validation",
    "",
    "`bash factory/checks.sh` runs every check and is what the factory gates on:",
    "",
    ...checks.map((check) => `- \`${check}\``),
    "",
    "Tests use the in-memory SQLite database `phpunit.xml` sets, never the `.env` database. Don't export `DB_DATABASE` around a test run: it overrides `phpunit.xml`.",
    ""
  ];
  if (sqlite) {
    lines.push(
      "## Job database",
      "",
      "Each worktree has its own `database/database.sqlite`, so jobs never share one. `touch database/database.sqlite && php artisan migrate --force` in the worktree creates and migrates it, and `php artisan serve --port=<port>` starts the app against it. No command in a job may use another checkout's database. Tests run through `factory/checks.sh`.",
      ""
    );
  }
  if (proxied) {
    lines.push(
      "## Local proxy",
      "",
      `\`APP_URL\` is ${proxied}, served by a local proxy (Herd, Valet or Caddy) in front of the app. The app trusts it in \`bootstrap/app.php\` (\`trustProxies(at: ['127.0.0.1', '::1'])\`). A job's app runs on its own port, never behind the proxy, so check redirects with the headers the proxy would add: \`curl -si http://127.0.0.1:<port>/dashboard -H 'X-Forwarded-Proto: https' -H 'X-Forwarded-Host: ${new URL(proxied).host}'\`. The \`location\` header must be relative or start with \`https://${new URL(proxied).host}\`.`,
      ""
    );
  }
  if (browser) {
    lines.push(
      "## Browser checks",
      "",
      `Browser checks use \`${browser}\` with the browser session the job header names. Don't use editor or environment preview tools: other jobs share their tabs.`,
      ""
    );
  }
  lines.push(
    "## Software factory",
    "",
    "`/factory <description>` (`$factory <description>` in Codex) creates a local",
    "job and builds it through intake \u2192 spec \u2192 build \u2192 gate \u2192 review \u2192 documentation",
    "\u2192 approval, one branch per job, delivered as a PR or a local merge. Confirmed review fixes pass through a teacher that",
    "records reusable lessons in `Knowledge/`; spec, build and review read relevant",
    "lessons first. `/factory run` resumes the local queue. Optional",
    "`/factory mitarbo <task-key>` reads one task through a connected Mitarbo tool.",
    "State is in `factory/jobs/` (gitignored). Checks:",
    "`factory/checks.sh`. Dashboard: `cd factory && python3 -m http.server`, then",
    "open http://localhost:8000/dashboard.html.",
    "",
    "Each job works in its own git worktree at `.worktrees/<job-id>` (gitignored).",
    "A tool run from the repository root that doesn't read `.gitignore` sees those",
    "copies too; exclude `.worktrees/` in its config.",
    "",
    "- What the project is for: <one line, so intake can tell what belongs>",
    `- Security hot spots: ${hotSpots.join("; ") || "<its auth, data access rules, payment and webhook code, where user input meets queries or HTML>"}`,
    `- Design system: ${design.join(", ") || "<where the design tokens, theme and shared components live>"}`,
    "- Users: <the kinds of users the app has>",
    "- A person must always see: changes to sign-in, registration or the Fortify features, migrations that drop or rename a table or column, and new Composer or npm dependencies",
    END
  );
  return lines.join("\n") + "\n";
}
async function usesProxy(ctx) {
  const url = await env(ctx, "APP_URL");
  if (!url) return void 0;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" || /\.(test|localhost)$/.test(hostname) ? url : void 0;
  } catch {
    return void 0;
  }
}
async function browserCommand(ctx) {
  if (await succeeds(ctx, "agent-browser", ["--version"])) return "agent-browser";
  if (await succeeds(ctx, "npx", ["--no-install", "agent-browser", "--version"])) return "npx --no-install agent-browser";
  return void 0;
}
var factory_setup_default = defineStep({
  id: "factory-setup",
  title: "Setting up the factory",
  // Jobs branch from the base branch, so there must be one with a commit.
  preflight: async (ctx) => await succeeds(ctx, "git", ["rev-parse", "--verify", "--quiet", "HEAD"]) || 'the factory needs a git repository with a commit to branch jobs from. Commit the new project first (git init && git add -A && git commit -m "Initial"), then run kitout.',
  skip: async (ctx) => {
    if (!ctx.exists("factory/config.json") || !ctx.exists("factory/checks.sh")) return false;
    if (await ctx.fileContains("factory/checks.sh", PLACEHOLDER)) return false;
    if ((await ignoredLines(ctx)).length) return false;
    if ((await unformattedMissing(ctx)).length) return false;
    for (const file of INSTRUCTION_FILES) {
      if (ctx.exists(file) && !await ctx.fileContains(file, "## Software factory")) return false;
    }
    return "already set up";
  },
  run: async (ctx) => {
    const bin = factoryBin(ctx);
    if (!bin && !ctx.dryRun) {
      throw new Error("The factory is not installed: run the skills step first (kitout apply laravel-php --only skills).");
    }
    if ((await ignoredLines(ctx)).length) {
      const lines = (await ctx.read(".gitignore")).split("\n");
      const kept = lines.flatMap((line) => line in UNIGNORE ? UNIGNORE[line] ? [UNIGNORE[line]] : [] : [line]);
      await ctx.write(".gitignore", kept.join("\n"));
    }
    await ctx.run(`${bin ?? "<factory>/bin"}/job`, ["init"]);
    const unformatted = await unformattedMissing(ctx);
    if (unformatted.length) {
      const current = await ctx.read(".prettierignore");
      await ctx.write(".prettierignore", `${current.replace(/\n*$/, "\n")}${unformatted.join("\n")}
`);
    }
    if (!ctx.exists("factory/checks.sh") || await ctx.fileContains("factory/checks.sh", PLACEHOLDER)) {
      await ctx.write("factory/checks.sh", await checksScript(ctx));
    }
    const browser = await browserCommand(ctx);
    if (browser && ctx.exists("factory/config.json")) await ctx.mergeJson("factory/config.json", { browser: { command: browser } });
    if (!browser) {
      ctx.note(
        "agent-browser isn't installed, so the factory's UI and UX reviewers can only read code: npm install -g agent-browser && agent-browser install"
      );
    }
    const proxied = await usesProxy(ctx);
    if (proxied && !await ctx.fileContains("bootstrap/app.php", "trustProxies")) {
      await ctx.replaceInFile(
        "bootstrap/app.php",
        /(->withMiddleware\(function \(Middleware \$middleware\): void \{\n)/,
        "$1        $middleware->trustProxies(at: ['127.0.0.1', '::1']);\n\n"
      );
    }
    const block = await section(ctx, browser);
    const files = INSTRUCTION_FILES.filter((file) => ctx.exists(file));
    for (const file of files.length ? files : ["AGENTS.md"]) {
      const current = ctx.exists(file) ? await ctx.read(file) : "";
      if (current.includes("## Software factory")) continue;
      await ctx.write(file, current ? `${current.replace(/\n*$/, "\n\n")}${block}` : block);
    }
    if (await env(ctx, "DB_CONNECTION") !== "sqlite") {
      ctx.note(
        "The app's database isn't SQLite, so jobs don't get their own database yet: run /factory setup in Claude Code to add one."
      );
    }
    ctx.note('Fill in what the project is for and its users under "Software factory" in AGENTS.md and CLAUDE.md.');
    ctx.note("Commit before the first /factory run: jobs branch from the base branch.");
  }
});

// src/presets/laravel-php/steps/fortify-actions.ts
var fortify_actions_default = defineStep({
  id: "fortify-actions",
  title: "Updating Fortify actions",
  skip: async (ctx) => {
    if (!ctx.exists("app/Actions/Fortify/CreateNewUser.php")) {
      return "no app/Actions/Fortify/CreateNewUser.php (Fortify registration not in this project)";
    }
    if (await ctx.fileContains("app/Actions/Fortify/CreateNewUser.php", "CreateUserData::fromRequest")) {
      return "already done";
    }
    return false;
  },
  run: async (ctx) => {
    for (const trait of ["app/Concerns/ProfileValidationRules.php", "app/Concerns/PasswordValidationRules.php"]) {
      if (!ctx.exists(trait)) throw new Error(`${trait} is missing; RegisterUserRequest uses it.`);
    }
    if (!ctx.dryRun && !await ctx.hasComposerPackage("spatie/laravel-data")) {
      throw new Error("spatie/laravel-data is not installed; run the spatie-packages step first.");
    }
    await ctx.copyStubsSafely("fortify-actions", { replace: ["app/Actions/Fortify/CreateNewUser.php"] });
  }
});

// src/presets/laravel-php/steps/husky.ts
var INSTALLER = ".husky/install.mjs";
var PREPARE = `node ${INSTALLER}`;
var HOOK = ".husky/pre-commit";
var CHECK = "composer test:husky";
var CHECK_LINE = /^composer test:husky\r?$/m;
var HUSKY_MANIFEST = "node_modules/husky/package.json";
var FACTORY_SETUP_FILES = {
  "factory/checks.sh": "# Written by kitout;",
  "AGENTS.md": "<!-- factory:start -->\n## Setup",
  "CLAUDE.md": "<!-- factory:start -->\n## Setup"
};
var FACTORY_NPM_INSTALL = /^npm (?:ci --prefer-offline|install) --no-audit --no-fund --loglevel=error$/m;
var COMPOSER_SCRIPTS = {
  insights: ["@php artisan insights"],
  "test:husky": [
    "Composer\\Config::disableProcessTimeout",
    "npm run check",
    "npm run types:check",
    "@php artisan config:clear --ansi",
    "@lint:check",
    "@types:check",
    "@insights"
  ],
  test: ["@test:husky", "@php artisan test"]
};
function prepareScript(current = "") {
  if (!current.trim() || /^husky(?: install)?$/.test(current.trim())) return PREPARE;
  if (current.split("&&").some((command) => command.trim() === PREPARE)) return current;
  return `${current} && ${PREPARE}`;
}
function composerScripts(current = {}) {
  const scripts = { ...current, ...COMPOSER_SCRIPTS };
  const setup = current.setup;
  if (Array.isArray(setup) && setup.includes("npm install") && !setup.includes(PREPARE)) {
    return { ...scripts, setup: setup.flatMap((command) => command === "npm install" ? [command, PREPARE] : [command]) };
  }
  return scripts;
}
async function factorySetupUpdates(ctx) {
  const updates = [];
  for (const [file, marker] of Object.entries(FACTORY_SETUP_FILES)) {
    if (!ctx.exists(file)) continue;
    const contents = await ctx.read(file);
    const start = contents.indexOf(marker);
    if (start === -1) continue;
    const end = file === "factory/checks.sh" ? contents.length : contents.indexOf("<!-- factory:end -->", start);
    if (end === -1) continue;
    const section2 = contents.slice(start, end);
    if (FACTORY_NPM_INSTALL.test(section2) && !section2.includes(PREPARE)) {
      const updated = section2.replace(FACTORY_NPM_INSTALL, `$&
${PREPARE}`);
      updates.push([file, contents.slice(0, start) + updated + contents.slice(end)]);
    }
  }
  return updates;
}
async function hookInstalled(ctx) {
  if (!ctx.exists(".git")) return true;
  if (!ctx.exists(".husky/_/pre-commit")) return false;
  const path = await exec("git", ["config", "--get", "core.hooksPath"], { cwd: ctx.cwd }).catch(() => "");
  return path.trim() === ".husky/_";
}
async function huskyInstalled(ctx) {
  if (!ctx.exists(HUSKY_MANIFEST) || !await ctx.hasNpmPackage("husky")) return false;
  const { version } = await ctx.readJson(HUSKY_MANIFEST);
  return version.startsWith("9.");
}
var husky_default = defineStep({
  id: "husky",
  title: "Setting up Husky pre-commit checks",
  skip: async (ctx) => {
    if (!ctx.exists("package.json")) return "no package.json";
    const npm = await ctx.readJson("package.json");
    const composer = await ctx.composerJson();
    const missing = [
      ...["check", "types:check"].filter((name) => !npm.scripts?.[name]).map((name) => `npm run ${name}`),
      ...["lint:check", "types:check"].filter((name) => !composer.scripts?.[name]).map((name) => `composer ${name}`)
    ];
    if (missing.length) return `missing checks: ${missing.join(", ")}`;
    if (!ctx.dryRun && !await ctx.hasComposerPackage("nunomaduro/phpinsights")) return "PHP Insights is missing";
    const composerReady = JSON.stringify(composer.scripts) === JSON.stringify(composerScripts(composer.scripts));
    const prepareReady = npm.scripts.prepare === prepareScript(npm.scripts.prepare);
    const installerReady = ctx.exists(INSTALLER) && await ctx.read(INSTALLER) === await ctx.readStub("husky", INSTALLER);
    const hookReady = await ctx.fileContains(HOOK, CHECK_LINE);
    return composerReady && prepareReady && installerReady && hookReady && await huskyInstalled(ctx) && await hookInstalled(ctx) && (await factorySetupUpdates(ctx)).length === 0 && "already set up";
  },
  run: async (ctx) => {
    await ctx.copyStubsSafely("husky");
    if (!await huskyInstalled(ctx)) {
      await ctx.npmInstall("husky@^9.1.7", { dev: true });
    }
    const composer = await ctx.composerJson();
    await ctx.writeJson("composer.json", { ...composer, scripts: composerScripts(composer.scripts) });
    const hook = ctx.exists(HOOK) ? await ctx.read(HOOK) : "";
    if (!CHECK_LINE.test(hook)) {
      const shebang = hook.match(/^#![^\n]*\n/)?.[0] ?? "";
      await ctx.write(HOOK, `${shebang}${CHECK}
${hook.slice(shebang.length)}`);
    }
    const npm = await ctx.readJson("package.json");
    await ctx.mergeJson("package.json", { scripts: { prepare: prepareScript(npm.scripts?.prepare) } });
    for (const [file, contents] of await factorySetupUpdates(ctx)) {
      await ctx.write(file, contents);
    }
    await ctx.run("node", [INSTALLER]);
  }
});

// src/presets/laravel-php/steps/phpinsights.ts
var PLUGIN = "dealerdirect/phpcodesniffer-composer-installer";
var phpinsights_default = defineStep({
  id: "phpinsights",
  title: "Installing phpinsights",
  skip: async (ctx) => await ctx.hasComposerPackage("nunomaduro/phpinsights") && "already installed",
  run: async (ctx) => {
    const composer = await ctx.composerJson();
    if (composer.config?.["allow-plugins"] !== true && composer.config?.["allow-plugins"]?.[PLUGIN] === void 0) {
      await ctx.run("composer", ["config", "--no-interaction", `allow-plugins.${PLUGIN}`, "true"]);
    }
    await ctx.composerRequire("nunomaduro/phpinsights", { dev: true });
  }
});

// src/presets/laravel-php/steps/phpinsights-config.ts
var CONFIG = "config/insights.php";
var PHPSTAN = "phpstan.neon";
var BASE_CONTROLLER = "app/Http/Controllers/Controller.php";
var SECURITY_CONTROLLER = "app/Http/Controllers/Settings/SecurityController.php";
var KIT_PASSKEYS = `        $props = [
            'canManageTwoFactor' => Features::canManageTwoFactorAuthentication(),
            'canManagePasskeys' => Features::canManagePasskeys(),
            'passkeys' => Features::canManagePasskeys()
                ? $request->user()
                    ->passkeys()
                    ->select(['id', 'name', 'credential', 'created_at', 'last_used_at'])
                    ->latest()
                    ->get()
                    ->map(fn ($passkey) => [
                        'id' => $passkey->id,
                        'name' => $passkey->name,
                        'authenticator' => $passkey->authenticator,
                        'created_at_diff' => $passkey->created_at->diffForHumans(),
                        'last_used_at_diff' => $passkey->last_used_at?->diffForHumans(),
                    ])
                    ->values()
                    ->all()
                : [],
`;
var NEW_PASSKEYS = `        $passkeys = [];

        if (Features::canManagePasskeys()) {
            $passkeys = $request->user()
                ->passkeys()
                ->select(['id', 'name', 'credential', 'created_at', 'last_used_at'])
                ->latest()
                ->get()
                ->map(fn ($passkey) => [
                    'id' => $passkey->id,
                    'name' => $passkey->name,
                    'authenticator' => $passkey->authenticator,
                    'created_at_diff' => $passkey->created_at->diffForHumans(),
                    'last_used_at_diff' => $passkey->last_used_at?->diffForHumans(),
                ])
                ->values()
                ->all();
        }

        $props = [
            'canManageTwoFactor' => Features::canManageTwoFactorAuthentication(),
            'canManagePasskeys' => Features::canManagePasskeys(),
            'passkeys' => $passkeys,
`;
var KIT_EMPTY_CONTROLLER = "abstract class Controller\n{\n    //\n}";
var PHPCS_AUTOLOAD = "vendor/squizlabs/php_codesniffer/autoload.php";
var phpinsights_config_default = defineStep({
  id: "phpinsights-config",
  title: "Configuring phpinsights",
  skip: async (ctx) => {
    const configDone = ctx.exists(CONFIG) && await ctx.read(CONFIG) === await ctx.readStub("phpinsights-config", CONFIG);
    const phpstanDone = !ctx.exists(PHPSTAN) || await ctx.fileContains(PHPSTAN, PHPCS_AUTOLOAD);
    const kitDone = !await ctx.fileContains(BASE_CONTROLLER, KIT_EMPTY_CONTROLLER) && !await ctx.fileContains(SECURITY_CONTROLLER, KIT_PASSKEYS);
    return configDone && phpstanDone && kitDone && "already done";
  },
  run: async (ctx) => {
    if (!ctx.dryRun && !await ctx.hasComposerPackage("nunomaduro/phpinsights")) {
      throw new Error("nunomaduro/phpinsights is not installed; run the phpinsights step first.");
    }
    if (!ctx.exists(CONFIG)) {
      await ctx.artisan(
        "vendor:publish",
        "--provider=NunoMaduro\\PhpInsights\\Application\\Adapters\\Laravel\\InsightsServiceProvider"
      );
    }
    await ctx.copyStubs("phpinsights-config");
    if (ctx.exists(BASE_CONTROLLER)) {
      await ctx.replaceInFile(BASE_CONTROLLER, KIT_EMPTY_CONTROLLER, "abstract class Controller\n{\n}", { optional: true });
    }
    if (ctx.exists(SECURITY_CONTROLLER)) {
      await ctx.replaceInFile(SECURITY_CONTROLLER, KIT_PASSKEYS, NEW_PASSKEYS, { optional: true });
    }
    if (ctx.exists(PHPSTAN) && !await ctx.fileContains(PHPSTAN, PHPCS_AUTOLOAD)) {
      if (await ctx.fileContains(PHPSTAN, /^    bootstrapFiles:\n/m)) {
        await ctx.replaceInFile(PHPSTAN, /^    bootstrapFiles:\n/m, `    bootstrapFiles:
        - ${PHPCS_AUTOLOAD}
`);
      } else {
        await ctx.replaceInFile(PHPSTAN, /^parameters:\n/m, `parameters:
    bootstrapFiles:
        - ${PHPCS_AUTOLOAD}

`);
      }
    }
  }
});

// src/presets/laravel-php/steps/pint-config.ts
var FILE2 = "pint.json";
var pint_config_default = defineStep({
  id: "pint-config",
  title: "Configuring Pint",
  skip: async (ctx) => ctx.exists(FILE2) && await ctx.read(FILE2) === await ctx.readStub("pint-config", FILE2) && "already done",
  run: async (ctx) => {
    await ctx.copyStubsSafely("pint-config", { replace: [FILE2] });
  }
});

// src/presets/laravel-php/steps/profile-settings.ts
var CONTROLLER = "app/Http/Controllers/Settings/ProfileController.php";
var REQUEST = "app/Http/Requests/Settings/ProfileUpdateRequest.php";
var REPOSITORY = "app/Repositories/Users/UserRepository.php";
var KIT_UPDATE = `    public function update(ProfileUpdateRequest $request): RedirectResponse
    {
        $request->user()->fill($request->validated());

        if ($request->user()->isDirty('email')) {
            $request->user()->email_verified_at = null;
        }

        $request->user()->save();
`;
var NEW_UPDATE = `    public function update(
        ProfileUpdateRequest $request,
        #[CurrentUser]
        User $user,
        UpdateUserAction $updateUser,
    ): RedirectResponse {
        $updateUser->handle($user, UpdateUserData::fromProfileRequest($request));
`;
var profile_settings_default = defineStep({
  id: "profile-settings",
  title: "Updating profile settings",
  skip: async (ctx) => {
    if (!ctx.exists(CONTROLLER)) return `no ${CONTROLLER}`;
    return await ctx.fileContains(CONTROLLER, "UpdateUserData::fromProfileRequest") && "already done";
  },
  run: async (ctx) => {
    if (!ctx.exists(REPOSITORY) && !ctx.dryRun) {
      throw new Error(`${REPOSITORY} is missing; run the fortify-actions step first.`);
    }
    if (!await ctx.fileContains(CONTROLLER, KIT_UPDATE)) {
      throw new Error(`${CONTROLLER}: update() is not the starter kit's version, so it was left alone.`);
    }
    const repositoryIsOurs = !ctx.exists(REPOSITORY) || await ctx.read(REPOSITORY) === await ctx.readStub("fortify-actions", REPOSITORY);
    await ctx.copyStubsSafely("profile-settings", { replace: [REQUEST, ...repositoryIsOurs ? [REPOSITORY] : []] });
    await ctx.addPhpImports(CONTROLLER, [
      "App\\Actions\\Users\\UpdateUserAction",
      "App\\Data\\Users\\UpdateUserData",
      "App\\Models\\User",
      "Illuminate\\Container\\Attributes\\CurrentUser"
    ]);
    await ctx.replaceInFile(CONTROLLER, KIT_UPDATE, NEW_UPDATE);
  }
});

// src/presets/laravel-php/steps/skills.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
var REPO = process.env.KITOUT_SKILLS_REPO ?? "git@github.com:IsaacHatilima/skills.git";
var BRAINSTORMING = "planning-brainstorming";
var EXTRAS = [BRAINSTORMING, "factory"];
var MARKERS = ["laravel-php-architecture/SKILL.md", `${BRAINSTORMING}/SKILL.md`, "factory/AGENT.md"];
var COMMANDS = [`.agents/skills/${BRAINSTORMING}`, `.claude/skills/${BRAINSTORMING}`];
function installedDir(ctx) {
  return [".skills", ".ai/skills"].find((dir) => MARKERS.every((marker) => ctx.exists(`${dir}/${marker}`)));
}
async function installSkills(ctx) {
  if (ctx.dryRun) {
    await ctx.run("git", ["clone", "--depth", "1", REPO, "<temp dir>"]);
    await ctx.run("<temp dir>/install", ["--project", ctx.cwd, "laravel-php-*", ...EXTRAS]);
    return await ctx.hasComposerPackage("laravel/boost") ? ".skills" : ".ai/skills";
  }
  const clone = await mkdtemp(join(tmpdir(), "kitout-skills-"));
  try {
    await ctx.run("git", ["clone", "--depth", "1", "--quiet", REPO, clone]);
    const installer = join(clone, "install");
    const list = await exec(installer, ["--list"], { cwd: clone });
    const listed = list.split("\n").map((line) => line.trim().split(/\s+/)[0] ?? "");
    const names = listed.filter((name) => name.startsWith("laravel-php-"));
    if (names.length === 0) throw new Error("The skills installer listed no laravel-php-* skills.");
    const missing = EXTRAS.filter((name) => !listed.includes(name));
    if (missing.length) throw new Error(`The skills installer doesn't list: ${missing.join(", ")}`);
    await ctx.run(installer, ["--project", ctx.cwd, ...names, ...EXTRAS]);
    const dir = installedDir(ctx);
    if (!dir) throw new Error("The skills installer finished without installing the expected skills in .skills or .ai/skills.");
    return dir;
  } finally {
    await rm(clone, { recursive: true, force: true });
  }
}
var skills_default = defineStep({
  id: "skills",
  title: "Installing skills",
  skip: (ctx) => installedDir(ctx) && COMMANDS.every((dir) => ctx.exists(`${dir}/SKILL.md`)) && "already installed",
  run: async (ctx) => {
    const dir = installedDir(ctx) ?? await installSkills(ctx);
    for (const command of COMMANDS) {
      if (!ctx.exists(`${command}/SKILL.md`)) await ctx.linkDirectory(`${dir}/${BRAINSTORMING}`, command);
    }
  }
});

// src/presets/laravel-php/steps/spatie-packages.ts
var PACKAGES = ["spatie/laravel-data", "spatie/laravel-query-builder"];
var spatie_packages_default = defineStep({
  id: "spatie-packages",
  title: "Installing Spatie packages",
  skip: async (ctx) => {
    for (const name of PACKAGES) if (!await ctx.hasComposerPackage(name)) return false;
    return "already installed";
  },
  run: async (ctx) => {
    const missing = [];
    for (const name of PACKAGES) if (!await ctx.hasComposerPackage(name)) missing.push(name);
    await ctx.composerRequire(missing);
  }
});

// src/presets/laravel-php/index.ts
var laravel_php_default = definePreset({
  name: "laravel-php",
  description: "Backend setup for a new Laravel app",
  check: (ctx) => ctx.exists("artisan") && ctx.exists("composer.json") ? true : "no artisan / composer.json found \u2014 run this from the root of a Laravel project",
  // Steps run top to bottom. Add new ones here as they are written.
  steps: [
    spatie_packages_default,
    fortify_actions_default,
    profile_settings_default,
    app_service_provider_default,
    pint_config_default,
    phpinsights_default,
    phpinsights_config_default,
    skills_default,
    factory_setup_default,
    husky_default
  ]
});

// src/presets/index.ts
var presets = [laravel_php_default];
var findPreset = (name) => presets.find((p) => p.name === name);

// src/context.ts
import { existsSync } from "node:fs";
import { cp, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join as join2, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// src/helpers/merge.ts
var isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
function mergeDeep(base, patch) {
  const result = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = result[key];
    if (isObject(current) && isObject(value)) {
      result[key] = mergeDeep(current, value);
    } else if (Array.isArray(current) && Array.isArray(value)) {
      const seen = new Set(current.map((item) => JSON.stringify(item)));
      result[key] = [...current, ...value.filter((item) => !seen.has(JSON.stringify(item)))];
    } else {
      result[key] = value;
    }
  }
  return result;
}

// src/context.ts
var PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
var Context = class {
  cwd;
  preset;
  dryRun;
  verbose;
  /** Actions recorded during the current step (shown under the step in dry-run / verbose). */
  actions = [];
  /** Things the user must do or know after the run, printed once at the end. */
  notes = [];
  constructor(opts) {
    this.cwd = opts.cwd;
    this.preset = opts.preset;
    this.dryRun = opts.dryRun;
    this.verbose = opts.verbose;
  }
  // ---------------------------------------------------------------- paths
  path(...parts) {
    return join2(this.cwd, ...parts);
  }
  /** Path inside this preset's stubs folder: stubs/<preset>/... */
  stubPath(...parts) {
    return join2(PACKAGE_ROOT, "stubs", this.preset, ...parts);
  }
  /** Tell the user something they must do or know; printed after the last step. */
  note(message) {
    if (!this.notes.includes(message)) this.notes.push(message);
  }
  record(action) {
    if (!this.actions.includes(action)) this.actions.push(action);
  }
  // ---------------------------------------------------------------- files
  exists(file) {
    return existsSync(this.path(file));
  }
  async read(file) {
    return readFile(this.path(file), "utf8");
  }
  async write(file, contents) {
    if (this.exists(file) && await this.read(file) === contents) return;
    this.record(`${this.exists(file) ? "update" : "create"} ${file}`);
    if (this.dryRun) return;
    await mkdir(dirname(this.path(file)), { recursive: true });
    await writeFile(this.path(file), contents);
  }
  /** Link project directories relatively so the link works in other checkouts too. */
  async linkDirectory(target, link) {
    const parent = dirname(this.path(link));
    this.record(`link ${link} \u2192 ${target}`);
    if (this.dryRun) return;
    await mkdir(parent, { recursive: true });
    await symlink(relative(parent, this.path(target)), this.path(link), "dir");
  }
  /**
   * Copy a file or folder from stubs/<preset>/<from> into the project at <to>
   * (defaults to the same relative path). Overwrites existing files.
   */
  async copyStub(from, to = from) {
    const source = this.stubPath(from);
    if (!existsSync(source)) {
      throw new Error(`Stub not found: ${relative(PACKAGE_ROOT, source)}`);
    }
    this.record(`copy stubs/${this.preset}/${from} \u2192 ${to}`);
    if (this.dryRun) return;
    await mkdir(dirname(this.path(to)), { recursive: true });
    await cp(source, this.path(to), { recursive: true, force: true });
  }
  /**
   * Copy every file under stubs/<preset>/<dir>/ into the project root, keeping
   * relative paths: stubs/laravel-php/fortify-actions/app/X.php → app/X.php.
   * Files whose contents already match are left alone. Returns the project paths.
   */
  async copyStubs(dir) {
    const files = await this.stubFiles(dir);
    for (const file of files) {
      await this.write(file, await readFile(this.stubPath(dir, file), "utf8"));
    }
    return files;
  }
  /**
   * copyStubs(), but refuses (before writing anything) when a file already exists with
   * different contents, unless it is listed in `replace`. Use `replace` for files the
   * step is meant to overwrite, such as a starter-kit file it rewrites.
   */
  async copyStubsSafely(dir, { replace = [] } = {}) {
    const clashes = [];
    for (const file of await this.stubFiles(dir)) {
      if (replace.includes(file) || !this.exists(file)) continue;
      if (await this.read(file) !== await this.readStub(dir, file)) clashes.push(file);
    }
    if (clashes.length) {
      throw new Error(`These files already exist with different contents:
    ${clashes.join("\n    ")}`);
    }
    return this.copyStubs(dir);
  }
  async readStub(dir, file) {
    return readFile(this.stubPath(dir, file), "utf8");
  }
  /** The project-relative paths of every file under stubs/<preset>/<dir>/. */
  async stubFiles(dir) {
    const root = this.stubPath(dir);
    if (!existsSync(root)) {
      throw new Error(`Stub folder not found: ${relative(PACKAGE_ROOT, root)}`);
    }
    return (await readdir(root, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile() && entry.name !== ".gitkeep").map((entry) => relative(root, join2(entry.parentPath, entry.name))).sort();
  }
  /**
   * Replace text in a project file. Throws when `search` is not found, so a
   * changed upstream file fails loudly instead of being silently left alone.
   * Pass `{ optional: true }` to allow no match.
   */
  async replaceInFile(file, search, replacement, { optional = false } = {}) {
    const contents = await this.read(file);
    const found = typeof search === "string" ? contents.includes(search) : search.test(contents);
    if (!found) {
      if (optional) return false;
      throw new Error(`Text to replace not found in ${file}: ${String(search)}`);
    }
    if (search instanceof RegExp) search.lastIndex = 0;
    const updated = typeof search === "string" ? contents.replace(search, () => replacement) : contents.replace(search, replacement);
    await this.write(file, updated);
    return true;
  }
  /**
   * Add `use` imports to a PHP file, keeping the import block sorted the way Pint's
   * Laravel preset does (alphabetical, case-insensitive). Existing imports are kept.
   */
  async addPhpImports(file, classes) {
    const contents = await this.read(file);
    const block = contents.match(/^(use [^;\n]+;\n)+/m);
    const existing = block ? block[0].trim().split("\n") : [];
    const wanted = classes.map((c2) => `use ${c2.replace(/^\\/, "")};`);
    const lines = [.../* @__PURE__ */ new Set([...existing, ...wanted])].sort(
      (a, b) => a.toLowerCase().replace(/;$/, "").localeCompare(b.toLowerCase().replace(/;$/, ""))
    );
    const updated = block ? contents.replace(block[0], lines.join("\n") + "\n") : contents.replace(/^(namespace [^;]+;\n)/m, `$1
${lines.join("\n")}
`);
    await this.write(file, updated);
  }
  /** True when `needle` (string or regex) appears in the file. False when the file is missing. */
  async fileContains(file, needle) {
    if (!this.exists(file)) return false;
    const contents = await this.read(file);
    return typeof needle === "string" ? contents.includes(needle) : needle.test(contents);
  }
  async readJson(file) {
    return JSON.parse(await this.read(file));
  }
  async writeJson(file, data) {
    const indent2 = this.exists(file) ? detectIndent(await this.read(file)) : 4;
    await this.write(file, JSON.stringify(data, null, indent2) + "\n");
  }
  /** Deep-merge `data` into a JSON file (created if missing), keeping its formatting style. */
  async mergeJson(file, data) {
    const current = this.exists(file) ? await this.readJson(file) : {};
    await this.writeJson(file, mergeDeep(current, data));
  }
  /** Set or add KEY=value in .env and .env.example (whichever exist). */
  async setEnv(values, files = [".env", ".env.example"]) {
    for (const file of files) {
      if (!this.exists(file)) continue;
      let contents = await this.read(file);
      for (const [key, value] of Object.entries(values)) {
        const line = `${key}=${value}`;
        const pattern = new RegExp(`^${key}=.*$`, "m");
        contents = pattern.test(contents) ? contents.replace(pattern, () => line) : contents.replace(/\n*$/, "\n") + line + "\n";
      }
      await this.write(file, contents);
    }
  }
  // ---------------------------------------------------------------- commands
  /** Run a command in the project. Output is captured and shown only on failure (or with --verbose). */
  async run(command, args = [], options = {}) {
    this.record(`run ${[command, ...args].join(" ")}`);
    if (this.dryRun) return "";
    return exec(command, args, { cwd: this.cwd, verbose: this.verbose, ...options });
  }
  async artisan(...args) {
    return this.run("php", ["artisan", ...args]);
  }
  // ---------------------------------------------------------------- composer
  async composerJson() {
    return this.readJson("composer.json");
  }
  async hasComposerPackage(name) {
    if (!this.exists("composer.json")) return false;
    const json = await this.composerJson();
    return Boolean(json.require?.[name] ?? json["require-dev"]?.[name]);
  }
  async composerRequire(packages, { dev = false } = {}) {
    const list = Array.isArray(packages) ? packages : [packages];
    await this.run("composer", ["require", ...dev ? ["--dev"] : [], ...list, "--no-interaction"]);
  }
  // ---------------------------------------------------------------- npm
  async hasNpmPackage(name) {
    if (!this.exists("package.json")) return false;
    const json = await this.readJson("package.json");
    return Boolean(json.dependencies?.[name] ?? json.devDependencies?.[name]);
  }
  async npmInstall(packages, { dev = false } = {}) {
    const list = Array.isArray(packages) ? packages : [packages];
    await this.run("npm", ["install", ...dev ? ["--save-dev"] : [], ...list]);
  }
};
function detectIndent(json) {
  const match = json.match(/^([ \t]+)"/m);
  if (!match) return 4;
  return match[1].includes("	") ? "	" : match[1].length;
}

// src/runner.ts
async function runPreset(preset, options) {
  const ctx = new Context({ cwd: options.cwd, preset: preset.name, dryRun: options.dryRun, verbose: options.verbose });
  const unknown = [...options.only, ...options.skip].filter((id) => !preset.steps.some((s) => s.id === id));
  if (unknown.length) {
    console.error(c.red(`Unknown step(s) for ${preset.name}: ${unknown.join(", ")}`));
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
    (s) => (options.only.length === 0 || options.only.includes(s.id)) && !options.skip.includes(s.id)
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
    c.bold(`
Applying ${preset.name}`) + c.dim(` to ${options.cwd}`) + (options.dryRun ? c.yellow(" [dry run \u2014 nothing will be changed]") : "") + "\n"
  );
  for (const [index, step] of steps.entries()) {
    const ok = await runStep(step, ctx, options);
    if (!ok) {
      console.log(
        `
${c.red(`Stopped at step ${index + 1} of ${steps.length}.`)} Fix the problem and run the same command again; finished steps will be skipped.
`
      );
      return 1;
    }
  }
  console.log(c.green(`
${options.dryRun ? "Dry run finished" : "Done"}.`) + "\n");
  if (ctx.notes.length) {
    console.log(c.bold("Next:"));
    for (const note of ctx.notes) console.log(`  \u2022 ${note}`);
    console.log("");
  }
  return 0;
}
async function runStep(step, ctx, options) {
  ctx.actions = [];
  const line = new StatusLine(step.title, !options.verbose).start();
  try {
    const skipReason = step.skip ? await step.skip(ctx) : false;
    if (skipReason) {
      line.skipped(skipReason);
      return true;
    }
    await step.run(ctx);
    line.done(options.dryRun && ctx.actions.length === 0 ? "no changes" : void 0);
    if (options.dryRun || options.verbose) printActions(ctx.actions);
    return true;
  } catch (error) {
    line.failed();
    printActions(ctx.actions);
    printError(error);
    return false;
  }
}
function printActions(actions) {
  for (const action of actions) console.log(c.dim(`    ${action}`));
}
function printError(error) {
  if (error instanceof CommandError) {
    console.log(`
  ${c.red(error.message)}`);
    if (error.output.trim()) {
      console.log(c.dim(indent(error.output.trimEnd(), "  \u2502 ")));
    }
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  console.log(`
  ${c.red(message)}`);
  if (process.env.KITOUT_DEBUG && error instanceof Error && error.stack) {
    console.log(c.dim(indent(error.stack, "  ")));
  }
}
var indent = (text, prefix) => text.split("\n").map((l) => prefix + l).join("\n");

// src/cli.ts
var HELP = `
${c.bold("kitout")} \u2014 apply your setup presets to a freshly created project

${c.bold("Usage")}
  kitout apply <preset> [options]   Run a preset's steps in the current project
  kitout list [preset]              List presets, or the steps of one preset

${c.bold("Options")}
  --dry-run          Show what would change without changing anything
  --only <step>      Run only this step (repeatable or comma-separated)
  --skip <step>      Skip this step (repeatable or comma-separated)
  --cwd <dir>        Project directory (default: current directory)
  -v, --verbose      Stream command output instead of hiding it
  -h, --help         Show this help
`;
async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      "dry-run": { type: "boolean", default: false },
      only: { type: "string", multiple: true, default: [] },
      skip: { type: "string", multiple: true, default: [] },
      cwd: { type: "string" },
      verbose: { type: "boolean", short: "v", default: false },
      help: { type: "boolean", short: "h", default: false }
    }
  });
  const [command, name] = positionals;
  if (values.help || !command) {
    console.log(HELP);
    return 0;
  }
  if (command === "list") {
    if (name) {
      const preset = findPreset(name);
      if (!preset) return unknownPreset(name);
      console.log(`
${c.bold(preset.name)} ${c.dim("\u2014 " + preset.description)}
`);
      for (const step of preset.steps) console.log(`  ${c.cyan(step.id.padEnd(24))} ${step.title}`);
      console.log();
      return 0;
    }
    console.log();
    for (const preset of presets) console.log(`  ${c.cyan(preset.name.padEnd(16))} ${preset.description}`);
    console.log();
    return 0;
  }
  if (command === "apply") {
    if (!name) {
      console.error(c.red("Which preset? e.g. kitout apply laravel-php"));
      return 1;
    }
    const preset = findPreset(name);
    if (!preset) return unknownPreset(name);
    const split = (list) => list.flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
    return runPreset(preset, {
      cwd: resolve2(values.cwd ?? process.cwd()),
      dryRun: values["dry-run"],
      verbose: values.verbose,
      only: split(values.only),
      skip: split(values.skip)
    });
  }
  console.error(c.red(`Unknown command: ${command}`));
  console.log(HELP);
  return 1;
}
function unknownPreset(name) {
  console.error(c.red(`Unknown preset: ${name}`));
  console.error(`Available: ${presets.map((p) => p.name).join(", ")}`);
  return 1;
}
main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    console.error(c.red(error instanceof Error ? error.message : String(error)));
    process.exit(1);
  }
);
