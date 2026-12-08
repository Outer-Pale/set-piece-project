// A throwaway checkout for scripts/deploy tests: the real script copied into <dir>/repo/scripts/, with stand-ins on
// PATH for git and openssl and a stand-in scripts/up, so a test never touches this checkout or starts anything.
// Each stand-in appends its call to the log. git prints TREE for `rev-parse HEAD^{tree}`; openssl prints SUBJECT.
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
  script(join(repo, 'scripts/up'), `echo "up $* $(env | grep '^IMAGE_' | sort | tr '\\n' ' ')" >> "${log}"`);
  script(join(bin, 'git'), `echo "git $*" >> "${log}"\n[ "$1 $2" = "rev-parse HEAD^{tree}" ] && echo "\${TREE:-${TREE}}"\nexit 0`);
  script(join(bin, 'openssl'), `echo "openssl $*" >> "${log}"\necho "subject=\${SUBJECT:-CN=setpiece.example}"`);
  return join(repo, 'scripts/deploy');
}
