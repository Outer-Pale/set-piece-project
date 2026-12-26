// scripts/backup-restore, the host side of a restore (docs/runbooks/backup-restore.md), in a throwaway checkout with a
// stand-in docker that records its calls: what it refuses, what it hands the container, and its prompts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE = resolve(fileURLToPath(import.meta.url), '../../backup-restore');
const KEY = 'AGE-SECRET-KEY-1TESTONLY';
const PIN = 'ghcr.io/x/init@sha256:aaaa';
const noScript = spawnSync('script', ['--version']).status === 0 ? false : 'util-linux script is not installed';

function host(t, { dotenv, running = '' } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'jit-restore-host-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'app-uuid');
  for (const d of ['app-uuid/scripts', 'app-uuid/platform/images/init', 'bin', 'elsewhere']) mkdirSync(join(dir, d), { recursive: true });
  copyFileSync(SOURCE, join(repo, 'scripts/backup-restore'));
  writeFileSync(join(repo, 'platform/images/init/pin.env'), `IMAGE_INIT=${PIN}\n`);
  if (dotenv !== undefined) writeFileSync(join(repo, '.env'), dotenv);
  writeFileSync(join(dir, 'calls'), '');
  writeFileSync(join(dir, 'bin/docker'), `#!/usr/bin/env bash
{ printf '%s\\x1f' "$@"; echo; } >> "${dir}/calls"
case $1 in
  ps) case " $* " in *" -a "* | *" -aq "* | *" -qa "*) echo stopped1 ;; *) printf '%s' '${running}' ;; esac ;;
  volume) [ "$2" != inspect ] || exit 1 ;;
  run) cat > "${dir}/stdin"; env > "${dir}/env"; [ ! -e "${dir}/refuse" ] || exit 1 ;;
esac
`);
  chmodSync(join(dir, 'bin/docker'), 0o755);
  const env = { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, LC_ALL: 'C.UTF-8', SHELL: '/bin/sh' };
  for (const k of Object.keys(env)) if (/^(BACKUP_|IMAGE_INIT$)/.test(k)) delete env[k];
  const calls = () => readFileSync(join(dir, 'calls'), 'utf8').split('\n').filter(Boolean).map((l) => l.split('\x1f').slice(0, -1));
  return {
    dir, repo, env, calls,
    run: (args, { input = `${KEY}\n`, cwd = join(dir, 'elsewhere') } = {}) =>
      spawnSync('bash', [join(repo, 'scripts/backup-restore'), ...args], { cwd, env, input, encoding: 'utf8', timeout: 20_000 }),
    /** What the container was given: its arguments, stdin, and the environment docker could pass on. */
    container: () => ({
      args: calls().find((c) => c[0] === 'run') ?? assert.fail('no container was run'),
      stdin: readFileSync(join(dir, 'stdin'), 'utf8'),
      env: Object.fromEntries(readFileSync(join(dir, 'env'), 'utf8').split('\n').filter((l) => l.startsWith('BACKUP_')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])),
    }),
    untouched: (what) => {
      assert.deepEqual(calls().filter((c) => c[0] !== 'ps').map((c) => c.join(' ')), [], `${what}: docker was asked to do something`);
      assert.ok(!existsSync(join(repo, 'secrets')), `${what}: secrets/ was made`);
    },
  };
}

test('jit-restore-host-refusals: a running platform, a missing file, no key or wrong arguments touch nothing', (t) => {
  for (const [what, opts, args, input, says] of [
    ['running', { running: 'abc123' }, ['app-uuid', 'latest'], undefined, /running/],
    ['missing file', {}, ['app-uuid', '/nowhere/setpiece.tar.age'], undefined, /\/nowhere\/setpiece\.tar\.age/],
    ['no key', {}, ['app-uuid', 'latest'], '', null],
    ['another project', {}, ['other-uuid', 'latest'], undefined, /not other-uuid's/],
    ['no backup named', {}, ['app-uuid'], undefined, /usage/],
  ]) {
    const h = host(t, opts);
    const r = h.run(args, { input });
    assert.notEqual(r.status, 0, `${what}: accepted`);
    if (says) assert.match(r.stderr, says, what);
    h.untouched(what);
  }
});

test('jit-restore-host-env: .env as Coolify and people write it, and a file given relative to where the person is', (t) => {
  const h = host(t, {
    dotenv: [
      'PUBLIC_URL=https://auth.example.test', 'BACKUP_S3_ENDPOINT=https://old.example.test',
      'BACKUP_S3_ENDPOINT="https://s3.example.test/?a=b"\r', "BACKUP_S3_BUCKET='bucket/folder'", 'NOT_BACKUP_S3_REGION=wrong',
      'BACKUP_S3_REGION=eu-central-1\r', 'IMAGE_INIT=', '',
    ].join('\n'),
  });
  let r = h.run(['app-uuid', 'latest'], { input: KEY }); // no newline at the end of the key
  assert.equal(r.status, 0, r.stderr);
  let c = h.container();
  assert.deepEqual(c.env, { BACKUP_S3_ENDPOINT: 'https://s3.example.test/?a=b', BACKUP_S3_BUCKET: 'bucket/folder', BACKUP_S3_REGION: 'eu-central-1' });
  assert.deepEqual(c.args.slice(-3), [PIN, 'restore', 'latest'], 'an empty IMAGE_INIT means the pinned image');
  assert.equal(c.stdin.trimEnd(), KEY);
  for (const m of ['app-uuid_pg-data:/pgvol', 'app-uuid_kafka-data:/kafka', 'app-uuid_lgtm-data:/lgtm', `${h.repo}/secrets:/secrets`]) assert.ok(c.args.includes(m), `not mounted: ${m}`);
  assert.ok(!h.calls().flat().some((a) => a.includes(KEY)), 'the private key is in a docker argument');

  // No .env, and a file in the person's own folder.
  const f = host(t);
  writeFileSync(join(f.dir, 'elsewhere/my backup.age'), 'x');
  r = f.run(['app-uuid', 'my backup.age']);
  assert.equal(r.status, 0, r.stderr);
  c = f.container();
  const mount = c.args.find((a) => a.startsWith(join(f.dir, 'elsewhere/my backup.age') + ':'));
  assert.ok(mount, `the file is not mounted: ${c.args.join(' ')}`);
  assert.equal(c.args.at(-1), mount.split(':')[1], 'the container is told another path');
});

/** Answers each prompt in turn on a terminal. Returns the exit code and all the terminal showed. */
function atTerminal(h, answers) {
  return new Promise((done, fail) => {
    const p = spawn('script', ['-qec', `bash '${join(h.repo, 'scripts/backup-restore')}' app-uuid latest`, '/dev/null'], { cwd: h.dir, env: h.env });
    let shown = '';
    const left = [...answers];
    const timer = setTimeout(() => { p.kill('SIGKILL'); fail(new Error(`no exit within 20 s; the terminal showed: ${shown}`)); }, 20_000);
    const seen = (b) => {
      shown += b;
      if (!left.length || !shown.includes(left[0][0])) return;
      const [, keys] = left.shift();
      setTimeout(() => p.stdin.write(`${keys}\r`), 300); // after the prompt has set the terminal
    };
    p.stdout.on('data', seen);
    p.stderr.on('data', seen);
    p.stdin.on('error', () => {});
    p.on('error', fail);
    p.on('close', (code) => { clearTimeout(timer); done({ code, shown }); });
  });
}

test('jit-restore-host-prompt: at a terminal, only the project name goes on, and the key is never shown', { skip: noScript }, async (t) => {
  for (const answer of ['yes', '']) {
    const h = host(t);
    const r = await atTerminal(h, [['project\'s name', answer]]);
    assert.notEqual(r.code, 0, r.shown);
    assert.match(r.shown, /nothing was changed/);
    h.untouched(`answered "${answer}"`);
  }
  const h = host(t);
  const r = await atTerminal(h, [['project\'s name', 'app-uuid'], ['Private key', KEY]]);
  assert.equal(r.code, 0, r.shown);
  assert.equal(h.container().stdin.trimEnd(), KEY);
  assert.ok(!r.shown.includes(KEY), 'the private key was shown');
});

test('restore-host-refused: the stopped containers stay when the container refuses the backup, and go when it is restored', (t) => {
  for (const refuse of [true, false]) {
    const h = host(t);
    if (refuse) writeFileSync(join(h.dir, 'refuse'), '');
    assert.equal(h.run(['app-uuid', 'latest']).status === 0, !refuse);
    assert.equal(h.calls().some((c) => c[0] === 'rm'), !refuse);
  }
});
