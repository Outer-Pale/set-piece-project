// A throwaway checkout for scripts/deploy tests: the real script copied into <dir>/repo/scripts/, with stand-ins on
// PATH for git and openssl and a stand-in scripts/up, so a test never touches this checkout or starts anything.
// Each stand-in appends its call to the log. git prints TREE for `rev-parse <commit>^{tree}`, and its checkout
// overwrites the copied scripts/deploy, as a real checkout of another commit would; openssl prints SUBJECT;
// scripts/up logs the release it was pointed at, and fails when UP_FAIL is set.
import { chmodSync, copyFileSync, mkdirSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEPLOY_SOURCE = resolve(fileURLToPath(import.meta.url), '../../deploy');
export const COMMIT = '1'.repeat(40);
export const TREE = '2'.repeat(40);

const script = (file, body) => {
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
};

/** Returns the path of the copied scripts/deploy. `bin` is the stand-in directory already on the test's PATH. */
export function deployRoot(dir, bin, log) {
  const repo = join(dir, 'repo');
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  copyFileSync(DEPLOY_SOURCE, join(repo, 'scripts/deploy'));
  chmodSync(join(repo, 'scripts/deploy'), 0o755);
  script(join(repo, 'scripts/up'), `echo "up $* $(env | grep '^IMAGE_' | sort | tr '\\n' ' ')" >> "${log}"\n[ -f "$SETPIECE_RELEASE/release.json" ] && echo "up-release $SETPIECE_RELEASE" >> "${log}"\n[ -z "$UP_FAIL" ]`);
  script(join(bin, 'git'), [
    `echo "git $*" >> "${log}"`,
    `case "$1 $2" in "rev-parse "*"^{tree}") echo "\${TREE:-${TREE}}" ;; "checkout "*) echo 'exit 7' > "${join(repo, 'scripts/deploy')}" ;; "merge-base --is-ancestor") [ -z "$NOT_ON_MAIN" ] || exit 1 ;; esac`,
    'exit 0',
  ].join('\n'));
  script(join(bin, 'openssl'), `echo "openssl $*" >> "${log}"\necho "subject=\${SUBJECT:-CN=setpiece.example}"`);
  return join(repo, 'scripts/deploy');
}
