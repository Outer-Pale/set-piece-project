import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, run } from '../main.ts';
import { buildFga } from '../fga.ts';
import { loadDeclarations } from '../inputs.ts';

const here = import.meta.dirname;
const repoRoot = join(here, '../../..');
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');
const tenantsYaml = readFileSync(join(repoRoot, 'deploy/tenants.yaml'), 'utf8');
const baseFga = readFileSync(join(repoRoot, 'fga/base.fga'), 'utf8');
const golden = (n: string, out: string) => {
  const path = join(here, `golden/${n}`);
  if (process.env.UPDATE_GOLDEN) writeFileSync(path, out);
  return readFileSync(path, 'utf8');
};

function declarationsWithAuthz(name: string, model: string): { path: string; text: string } {
  const d = JSON.parse(read('fixtures/declarations/sample.json'));
  d.service.name = name;
  d.authz = { model, relations: [{ type: `${name.replaceAll('-', '_')}_example`, relation: 'can_read', sensitive: false }] };
  return { path: `contracts/${name}/declarations.json`, text: JSON.stringify(d) };
}

const MODEL = 'src/authz/model.fga';
const decls = (...names: string[]) => loadDeclarations(names.map((n) => declarationsWithAuthz(n, MODEL)));
const fixtures: Record<string, string> = {
  'fga/base.fga': baseFga,
  'services/sample/src/authz/model.fga': read('fixtures/fga/sample.fga'),
  'services/sample-sink/src/authz/model.fga': read('fixtures/fga/sample-sink.fga'),
};
const readFixture = (p: string): string => {
  const t = fixtures[p];
  if (t === undefined) throw new Error(`ENOENT: ${p}`);
  return t;
};

describe('fga', () => {
  it('modules compose into fga.mod and model.json', () => {
    // Declared out of order: the output is sorted by service.
    const out = buildFga(decls('sample-sink', 'sample'), readFixture)!;
    expect(out.mod).toBe(golden('fga.mod', out.mod));
    expect(out.modelJson).toBe(golden('model.json', out.modelJson));
    expect(out.mod).toContain("schema: '1.2'");
    const types = JSON.parse(out.modelJson).type_definitions.map((t: { type: string }) => t.type);
    expect(types).toEqual([...types].sort());
    expect(types).toEqual(expect.arrayContaining(['tenant', 'floor', 'user', 'app', 'sample_example', 'sample_sink_item']));
  });

  it('generate() writes both files from the readFile input', () => {
    const files = generate({ tenantsYaml, declarations: [declarationsWithAuthz('sample', MODEL)], readFile: readFixture });
    // The real fga CLI refuses `../` in fga.mod (plan 05-23, OQ-5), so the module is copied under fga/modules/.
    expect(files.get('fga/fga.mod')).toContain('  - modules/sample.fga');
    expect(files.get('fga/fga.mod')!.replace(/^#.*\n/, '')).not.toContain('..');
    expect(files.get('fga/modules/sample.fga')).toBe(fixtures['services/sample/src/authz/model.fga']);
    expect(JSON.parse(files.get('fga/model.json')!).type_definitions.length).toBeGreaterThan(4);
  });

  it('fga-no-authz-no-files: declarations without authz produce neither file', () => {
    expect(buildFga(loadDeclarations([{ path: 'a.json', text: read('fixtures/declarations/sample.json') }]), readFixture)).toBeUndefined();
    const files = generate({ tenantsYaml, declarations: [{ path: 'a.json', text: read('fixtures/declarations/sample.json') }] });
    expect(files.has('fga/fga.mod')).toBe(false);
    expect(files.has('fga/model.json')).toBe(false);
  });

  it('fga-module-missing: a model naming a missing file throws, naming the service and path', () => {
    expect(() => buildFga(decls('sample', 'sample-sink'), (p) => (p.includes('sample-sink') ? readFixture('nope') : readFixture(p)))).toThrow(
      /sample-sink: model module services\/sample-sink\/src\/authz\/model\.fga cannot be read/,
    );
  });

  it('fga-module-unparseable: a module with a syntax error throws, naming the service', () => {
    const bad = { ...fixtures, 'services/sample/src/authz/model.fga': 'module sample\ntype x (' };
    expect(() => buildFga(decls('sample', 'sample-sink'), (p) => bad[p]!)).toThrow(/^sample: .*does not compose.*syntax error/);
  });

  it('fga-compose-error: a module extending an unknown type throws, naming the service', () => {
    const bad = {
      ...fixtures,
      'services/sample-sink/src/authz/model.fga': 'module sample_sink\nextend type nope\n  relations\n    define y: [user]\n',
    };
    expect(() => buildFga(decls('sample', 'sample-sink'), (p) => bad[p]!)).toThrow(/^sample-sink: .*does not compose.*nope/);
  });

  it('fga-check-stale: --check against a stale committed fga/fga.mod fails naming it', () => {
    const root = mkdtempSync(join(repoRoot, '.work/fga-'));
    mkdirSync(join(root, 'deploy'), { recursive: true });
    cpSync(join(repoRoot, 'deploy/tenants.yaml'), join(root, 'deploy/tenants.yaml'));
    for (const [p, t] of Object.entries(fixtures)) {
      mkdirSync(join(root, p, '..'), { recursive: true });
      writeFileSync(join(root, p), t);
    }
    const d = declarationsWithAuthz('sample', MODEL);
    mkdirSync(join(root, 'contracts/sample'), { recursive: true });
    writeFileSync(join(root, d.path), d.text);
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    expect(run(root, [], log)).toBe(0);
    expect(run(root, ['--check'], log)).toBe(0);
    writeFileSync(join(root, 'fga/fga.mod'), `${readFileSync(join(root, 'fga/fga.mod'), 'utf8')}# stale\n`);
    lines.length = 0;
    expect(run(root, ['--check'], log)).toBe(1);
    expect(lines.join('\n')).toContain('fga/fga.mod (differs)');
  });

  it('stand-in-base-drift-refused: a services/<svc>/test/authz/base.fga differing from fga/base.fga fails, naming the file', () => {
    const same = { ...fixtures, 'services/sample/test/authz/base.fga': baseFga };
    expect(buildFga(decls('sample'), (p) => readFixtureIn(same, p))).toBeDefined();
    const drift = { ...fixtures, 'services/sample/test/authz/base.fga': `${baseFga}type extra\n` };
    expect(() => buildFga(decls('sample'), (p) => readFixtureIn(drift, p))).toThrow(/services\/sample\/test\/authz\/base\.fga/);
  });
});

function readFixtureIn(files: Record<string, string>, p: string): string {
  const t = files[p];
  if (t === undefined) throw new Error(`ENOENT: ${p}`);
  return t;
}
