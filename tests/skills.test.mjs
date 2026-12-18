import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const skill = 'planning-brainstorming';

function project(t, home) {
  const cwd = mkdtempSync(join(tmpdir(), 'kitout-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function write(path, contents = '') {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), contents);
  }
  write('artisan');
  write('composer.json', home === '.skills' ? '{"require-dev":{"laravel/boost":"*"}}' : '{}');
  write(`${home}/laravel-php-architecture/SKILL.md`);
  write(`${home}/factory/AGENT.md`);
  write(`${home}/${skill}/SKILL.md`, 'installed skill');

  const apply = (...args) => execFileSync(process.execPath, [cli, 'apply', 'laravel-php', '--only', 'skills', ...args], {
    cwd, encoding: 'utf8', env: { ...process.env, KITOUT_SKILLS_REPO: join(cwd, 'unavailable') },
  });
  return { cwd, write, apply };
}

for (const home of ['.skills', '.ai/skills']) {
  test(`repairs command discovery from ${home} offline and skips the next run`, (t) => {
    const { cwd, apply } = project(t, home);
    const preview = apply('--dry-run');
    const hosts = ['.agents', '.claude'];
    for (const host of hosts) {
      assert.ok(preview.includes(`${host}/skills/${skill}`));
      assert.ok(!existsSync(join(cwd, host)));
    }

    apply();
    for (const host of hosts) {
      const link = join(cwd, host, 'skills', skill);
      assert.ok(!isAbsolute(readlinkSync(link)));
      assert.equal(readFileSync(join(link, 'SKILL.md'), 'utf8'), 'installed skill');
    }
    assert.match(apply(), /skipped: already installed/);
  });
}

test('preserves an existing command when registering the other host', (t) => {
  const { cwd, write, apply } = project(t, '.skills');
  const existing = `.agents/skills/${skill}/SKILL.md`;
  write(existing, 'custom command');
  apply();
  assert.equal(readFileSync(join(cwd, existing), 'utf8'), 'custom command');
  assert.equal(readFileSync(join(cwd, '.claude/skills', skill, 'SKILL.md'), 'utf8'), 'installed skill');
});
