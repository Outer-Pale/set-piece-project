import { chmodSync, cpSync, existsSync, mkdtempSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { run } from '../main.ts';

// kafka/init.base.sh runs the generated script with `bash /kafka/init.sh`, but the repository keeps every script the stack
// runs at 100755, and main.ts writes `.sh` files 0755. A regenerate after a checkout that lost the bit must restore it,
// and must not make the JSON and YAML outputs executable.
const repoRoot = join(import.meta.dirname, '../../..');
const root = mkdtempSync(join(tmpdir(), 'jit-gen-modes-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function scratch(): void {
  mkdirSync(join(root, 'deploy'), { recursive: true });
  cpSync(join(repoRoot, 'deploy/tenants.yaml'), join(root, 'deploy/tenants.yaml'));
  cpSync(join(import.meta.dirname, 'fixtures/compose.base.fixture.yaml'), join(root, 'compose.base.yaml'));
  mkdirSync(join(root, 'fga'), { recursive: true });
  cpSync(join(repoRoot, 'fga/base.fga'), join(root, 'fga/base.fga'));
  for (const svc of ['sample', 'sample-sink', 'permissions', 'people']) {
    mkdirSync(join(root, 'contracts', svc), { recursive: true });
    cpSync(join(repoRoot, 'contracts', svc, 'declarations.json'), join(root, 'contracts', svc, 'declarations.json'));
    const model = join('services', svc, 'src/authz/model.fga');
    if (existsSync(join(repoRoot, model))) {
      mkdirSync(join(root, model, '..'), { recursive: true });
      cpSync(join(repoRoot, model), join(root, model));
    }
  }
}

const mode = (rel: string) => statSync(join(root, rel)).mode & 0o777;

describe('jit: generated file modes', () => {
  it('writes kafka/init.sh executable and the connector and index files not executable', () => {
    scratch();
    expect(run(root, [], () => {})).toBe(0);
    expect(mode('kafka/init.sh') & 0o100).toBe(0o100);
    for (const rel of ['connect/sample.json', 'connect/sample-sink.json', 'platform/index.json', 'compose.services.yaml']) {
      expect(mode(rel) & 0o111, rel).toBe(0);
    }
    expect(run(root, ['--check'], () => {})).toBe(0);
  });

  it('a regenerate restores the executable bit on a script that lost it', () => {
    chmodSync(join(root, 'kafka/init.sh'), 0o644);
    expect(run(root, [], () => {})).toBe(0);
    expect(mode('kafka/init.sh') & 0o100).toBe(0o100);
  });
});
