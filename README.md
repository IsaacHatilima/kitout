# kitout

Apply your own setup to a freshly created project. Create the project the normal way
(`laravel new my-app` with whatever starter kit, teams and Fortify options you want), then:

```bash
cd my-app
git init && git add -A && git commit -m "Initial"   # the factory step branches jobs from a commit
npx github:IsaacHatilima/kitout apply laravel-php
```

```text
✔ Installing Spatie packages
✔ Updating Fortify actions
…
✔ Installing skills
✔ Setting up the factory
✔ Setting up Husky pre-commit checks
```

The Laravel PHP preset installs the laravel-php skills, `planning-brainstorming` and the factory from
the skills repository, then runs `/factory setup` for the app. This includes the factory's `job init`, a
`factory/checks.sh` built from the project's tools, the browser command, and Setup, Validation,
Job database and Software factory sections in AGENTS.md and CLAUDE.md. It stops ignoring the
installed skills, agents and instruction files in `.gitignore`, since job worktrees only have
committed files. Afterwards, fill in what the project is for and its users in those files, commit,
and run `/factory <description>`.

To brainstorm, start a new session and type `$planning-brainstorming` in Codex or
`/planning-brainstorming` in Claude Code. Both commands link to the same installed skill.
If you ran an older version of Kitout, run `kitout apply laravel-php --only skills` to add
any missing links.

On starter kits that provide the npm and Composer checks, the preset installs Husky and runs
`composer test:husky` before each `git commit`. A failed check blocks the commit. `composer test`
runs the same checks followed by the Laravel test suite. `composer setup` and `factory/checks.sh`
install the hook explicitly. If you set up a checkout by hand, run `npm run prepare` after installing
dependencies when the project disables npm lifecycle scripts.

## Commands

```bash
kitout list                         # presets
kitout list laravel-php             # steps in a preset, with their ids
kitout apply laravel-php            # run every step
kitout apply laravel-php --dry-run  # show what would change, change nothing
kitout apply laravel-php --only fortify-actions
kitout apply laravel-php --only husky
kitout apply laravel-php --skip phpinsights,phpinsights-config,husky
kitout apply laravel-php -v         # stream command output
```

## How a run behaves

- Steps run top to bottom. Each one shows as one line: `✔` done, `–` skipped (with the reason), `✖` failed.
- **The first failure stops the run** and prints the failing command's output.
- **Re-running is safe.** Each step's `skip` check detects work that is already done, so after
  fixing a failure you run the same command again and finished steps are skipped.
- File writes that would not change anything are no-ops.
- Before any step runs, the preset's `check` makes sure you're in the right kind of project, and
  each selected step's `preflight` checks what it needs (the factory step: a git commit).
- Anything you must do afterwards is listed under **Next:** at the end of the run.

## Layout

```text
src/
  cli.ts                     argument parsing (apply, list)
  runner.ts                  runs steps, output, dry-run, --only/--skip
  context.ts                 the `ctx` helpers every step gets
  types.ts                   Step and Preset types
  presets/
    index.ts                 register presets here
    laravel-php/
      index.ts               the preset: check + ordered list of steps
      steps/*.ts             one file per step
stubs/
  laravel-php/
    <step-id>/               files that step copies, at their project-relative paths
                             (stubs/laravel-php/fortify-actions/app/X.php → app/X.php)
```

## Adding a step

1. Create `src/presets/laravel-php/steps/<id>.ts`:

   ```ts
   import { defineStep } from '../../../types.js';

   export default defineStep({
     id: 'spatie-data',
     title: 'Installing spatie/laravel-data',
     skip: async (ctx) => (await ctx.hasComposerPackage('spatie/laravel-data')) && 'already installed',
     run: async (ctx) => {
       await ctx.composerRequire('spatie/laravel-data');
     },
   });
   ```

2. Add it to the `steps` array in `src/presets/laravel-php/index.ts`, in the position it should run.
3. Files it copies go in `stubs/laravel-php/<step-id>/`, at the same path they should land in the
   project, and the step calls `ctx.copyStubs('<step-id>')`.

### `ctx` helpers

| Helper | Does |
|---|---|
| `exists(file)`, `fileContains(file, text\|regex)`, `read(file)`, `readJson(file)` | inspect the project (use these in `skip`) |
| `write(file, contents)` | create/overwrite a file |
| `linkDirectory(target, link)` | create a relative symlink to a project directory |
| `copyStubs(dir)` | copy every file in `stubs/<preset>/<dir>/` into the project (dry-run lists each file) |
| `copyStubsSafely(dir, { replace })` | same, but stops before writing if a file exists with different contents, unless listed in `replace` |
| `addPhpImports(file, classes)` | add `use` lines to a PHP file, sorted the way Pint does |
| `stubFiles(dir)`, `readStub(dir, file)` | list / read a step's stub files (e.g. to refuse overwriting a user's file) |
| `copyStub(from, to?)` | copy one file or folder from `stubs/<preset>/` |
| `replaceInFile(file, search, replacement, { optional })` | targeted edit; **throws if `search` isn't found** so upstream changes fail loudly |
| `mergeJson(file, data)` | deep-merge into a JSON file (arrays are unioned) |
| `setEnv({ KEY: 'value' })` | set keys in `.env` and `.env.example` |
| `hasComposerPackage(name)`, `composerRequire(pkgs, { dev })` | Composer |
| `hasNpmPackage(name)`, `npmInstall(pkgs, { dev })` | npm |
| `artisan(...args)`, `run(cmd, args)` | run commands in the project (no shell) |
| `note(message)` | tell the user something to do afterwards, printed under **Next:** |

All helpers that change something respect `--dry-run`.

## Development

```bash
npm install
npm link        # makes `kitout` / `npx kitout` use this folder
npm run dev     # rebuild on save
npm test        # rebuild and test the bundled CLI
```

Run `npm run build` and commit `dist/cli.js` after changing the TypeScript source. GitHub installs
use the bundled CLI so Kitout can run in projects that disable npm lifecycle scripts.

Adding a preset (`laravel-rust`, `nest`): copy the `laravel-php` folder, give it its own `check`,
and register it in `src/presets/index.ts`.
