import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec, type ExecOptions } from './helpers/exec.js';
import { mergeDeep } from './helpers/merge.js';

/** Root of the kitout package (where `stubs/` lives), both from src and dist. */
const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface ContextOptions {
  cwd: string;
  preset: string;
  dryRun: boolean;
  verbose: boolean;
}

/**
 * Everything a step needs. All paths are relative to the target project.
 * Every method that changes something respects --dry-run: it records what it
 * would do instead of doing it.
 */
export class Context {
  readonly cwd: string;
  readonly preset: string;
  readonly dryRun: boolean;
  readonly verbose: boolean;

  /** Actions recorded during the current step (shown under the step in dry-run / verbose). */
  actions: string[] = [];

  /** Things the user must do or know after the run, printed once at the end. */
  notes: string[] = [];

  constructor(opts: ContextOptions) {
    this.cwd = opts.cwd;
    this.preset = opts.preset;
    this.dryRun = opts.dryRun;
    this.verbose = opts.verbose;
  }

  // ---------------------------------------------------------------- paths

  path(...parts: string[]): string {
    return join(this.cwd, ...parts);
  }

  /** Path inside this preset's stubs folder: stubs/<preset>/... */
  stubPath(...parts: string[]): string {
    return join(PACKAGE_ROOT, 'stubs', this.preset, ...parts);
  }

  /** Tell the user something they must do or know; printed after the last step. */
  note(message: string): void {
    if (!this.notes.includes(message)) this.notes.push(message);
  }

  private record(action: string): void {
    if (!this.actions.includes(action)) this.actions.push(action);
  }

  // ---------------------------------------------------------------- files

  exists(file: string): boolean {
    return existsSync(this.path(file));
  }

  async read(file: string): Promise<string> {
    return readFile(this.path(file), 'utf8');
  }

  async write(file: string, contents: string): Promise<void> {
    if (this.exists(file) && (await this.read(file)) === contents) return;
    this.record(`${this.exists(file) ? 'update' : 'create'} ${file}`);
    if (this.dryRun) return;
    await mkdir(dirname(this.path(file)), { recursive: true });
    await writeFile(this.path(file), contents);
  }

  /** Link project directories relatively so the link works in other checkouts too. */
  async linkDirectory(target: string, link: string): Promise<void> {
    const parent = dirname(this.path(link));
    this.record(`link ${link} → ${target}`);
    if (this.dryRun) return;
    await mkdir(parent, { recursive: true });
    await symlink(relative(parent, this.path(target)), this.path(link), 'dir');
  }

  /**
   * Copy a file or folder from stubs/<preset>/<from> into the project at <to>
   * (defaults to the same relative path). Overwrites existing files.
   */
  async copyStub(from: string, to: string = from): Promise<void> {
    const source = this.stubPath(from);
    if (!existsSync(source)) {
      throw new Error(`Stub not found: ${relative(PACKAGE_ROOT, source)}`);
    }
    this.record(`copy stubs/${this.preset}/${from} → ${to}`);
    if (this.dryRun) return;
    await mkdir(dirname(this.path(to)), { recursive: true });
    await cp(source, this.path(to), { recursive: true, force: true });
  }

  /**
   * Copy every file under stubs/<preset>/<dir>/ into the project root, keeping
   * relative paths: stubs/laravel-php/fortify-actions/app/X.php → app/X.php.
   * Files whose contents already match are left alone. Returns the project paths.
   */
  async copyStubs(dir: string): Promise<string[]> {
    const files = await this.stubFiles(dir);
    for (const file of files) {
      await this.write(file, await readFile(this.stubPath(dir, file), 'utf8'));
    }
    return files;
  }

  /**
   * copyStubs(), but refuses (before writing anything) when a file already exists with
   * different contents, unless it is listed in `replace`. Use `replace` for files the
   * step is meant to overwrite, such as a starter-kit file it rewrites.
   */
  async copyStubsSafely(dir: string, { replace = [] }: { replace?: string[] } = {}): Promise<string[]> {
    const clashes: string[] = [];
    for (const file of await this.stubFiles(dir)) {
      if (replace.includes(file) || !this.exists(file)) continue;
      if ((await this.read(file)) !== (await this.readStub(dir, file))) clashes.push(file);
    }
    if (clashes.length) {
      throw new Error(`These files already exist with different contents:\n    ${clashes.join('\n    ')}`);
    }
    return this.copyStubs(dir);
  }

  async readStub(dir: string, file: string): Promise<string> {
    return readFile(this.stubPath(dir, file), 'utf8');
  }

  /** The project-relative paths of every file under stubs/<preset>/<dir>/. */
  async stubFiles(dir: string): Promise<string[]> {
    const root = this.stubPath(dir);
    if (!existsSync(root)) {
      throw new Error(`Stub folder not found: ${relative(PACKAGE_ROOT, root)}`);
    }
    return (await readdir(root, { recursive: true, withFileTypes: true }))
      .filter((entry) => entry.isFile() && entry.name !== '.gitkeep')
      .map((entry) => relative(root, join(entry.parentPath, entry.name)))
      .sort();
  }

  /**
   * Replace text in a project file. Throws when `search` is not found, so a
   * changed upstream file fails loudly instead of being silently left alone.
   * Pass `{ optional: true }` to allow no match.
   */
  async replaceInFile(
    file: string,
    search: string | RegExp,
    replacement: string,
    { optional = false }: { optional?: boolean } = {},
  ): Promise<boolean> {
    const contents = await this.read(file);
    const found = typeof search === 'string' ? contents.includes(search) : search.test(contents);
    if (!found) {
      if (optional) return false;
      throw new Error(`Text to replace not found in ${file}: ${String(search)}`);
    }
    if (search instanceof RegExp) search.lastIndex = 0;
    const updated =
      typeof search === 'string' ? contents.replace(search, () => replacement) : contents.replace(search, replacement);
    await this.write(file, updated);
    return true;
  }

  /**
   * Add `use` imports to a PHP file, keeping the import block sorted the way Pint's
   * Laravel preset does (alphabetical, case-insensitive). Existing imports are kept.
   */
  async addPhpImports(file: string, classes: string[]): Promise<void> {
    const contents = await this.read(file);
    const block = contents.match(/^(use [^;\n]+;\n)+/m);
    const existing = block ? block[0].trim().split('\n') : [];
    const wanted = classes.map((c) => `use ${c.replace(/^\\/, '')};`);
    const lines = [...new Set([...existing, ...wanted])].sort((a, b) =>
      a.toLowerCase().replace(/;$/, '').localeCompare(b.toLowerCase().replace(/;$/, '')),
    );
    const updated = block
      ? contents.replace(block[0], lines.join('\n') + '\n')
      : contents.replace(/^(namespace [^;]+;\n)/m, `$1\n${lines.join('\n')}\n`);
    await this.write(file, updated);
  }

  /** True when `needle` (string or regex) appears in the file. False when the file is missing. */
  async fileContains(file: string, needle: string | RegExp): Promise<boolean> {
    if (!this.exists(file)) return false;
    const contents = await this.read(file);
    return typeof needle === 'string' ? contents.includes(needle) : needle.test(contents);
  }

  async readJson<T = any>(file: string): Promise<T> {
    return JSON.parse(await this.read(file)) as T;
  }

  async writeJson(file: string, data: Record<string, unknown>): Promise<void> {
    const indent = this.exists(file) ? detectIndent(await this.read(file)) : 4;
    await this.write(file, JSON.stringify(data, null, indent) + '\n');
  }

  /** Deep-merge `data` into a JSON file (created if missing), keeping its formatting style. */
  async mergeJson(file: string, data: Record<string, unknown>): Promise<void> {
    const current = this.exists(file) ? await this.readJson(file) : {};
    await this.writeJson(file, mergeDeep(current, data));
  }

  /** Set or add KEY=value in .env and .env.example (whichever exist). */
  async setEnv(values: Record<string, string>, files = ['.env', '.env.example']): Promise<void> {
    for (const file of files) {
      if (!this.exists(file)) continue;
      let contents = await this.read(file);
      for (const [key, value] of Object.entries(values)) {
        const line = `${key}=${value}`;
        const pattern = new RegExp(`^${key}=.*$`, 'm');
        contents = pattern.test(contents)
          ? contents.replace(pattern, () => line)
          : contents.replace(/\n*$/, '\n') + line + '\n';
      }
      await this.write(file, contents);
    }
  }

  // ---------------------------------------------------------------- commands

  /** Run a command in the project. Output is captured and shown only on failure (or with --verbose). */
  async run(command: string, args: string[] = [], options: ExecOptions = {}): Promise<string> {
    this.record(`run ${[command, ...args].join(' ')}`);
    if (this.dryRun) return '';
    return exec(command, args, { cwd: this.cwd, verbose: this.verbose, ...options });
  }

  async artisan(...args: string[]): Promise<string> {
    return this.run('php', ['artisan', ...args]);
  }

  // ---------------------------------------------------------------- composer

  async composerJson(): Promise<{ require?: Record<string, string>; 'require-dev'?: Record<string, string> } & Record<string, any>> {
    return this.readJson('composer.json');
  }

  async hasComposerPackage(name: string): Promise<boolean> {
    if (!this.exists('composer.json')) return false;
    const json = await this.composerJson();
    return Boolean(json.require?.[name] ?? json['require-dev']?.[name]);
  }

  async composerRequire(packages: string | string[], { dev = false }: { dev?: boolean } = {}): Promise<void> {
    const list = Array.isArray(packages) ? packages : [packages];
    await this.run('composer', ['require', ...(dev ? ['--dev'] : []), ...list, '--no-interaction']);
  }

  // ---------------------------------------------------------------- npm

  async hasNpmPackage(name: string): Promise<boolean> {
    if (!this.exists('package.json')) return false;
    const json = await this.readJson('package.json');
    return Boolean(json.dependencies?.[name] ?? json.devDependencies?.[name]);
  }

  async npmInstall(packages: string | string[], { dev = false }: { dev?: boolean } = {}): Promise<void> {
    const list = Array.isArray(packages) ? packages : [packages];
    await this.run('npm', ['install', ...(dev ? ['--save-dev'] : []), ...list]);
  }
}

function detectIndent(json: string): number | string {
  const match = json.match(/^([ \t]+)"/m);
  if (!match) return 4;
  return match[1].includes('\t') ? '\t' : match[1].length;
}
