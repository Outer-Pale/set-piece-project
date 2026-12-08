import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, readInputs } from '../main.ts';
import type { DeclarationsFile } from '../inputs.ts';

// `platform:generate --check` fails CI on any byte change, so the Phase 4 outputs must not depend on the order of the
// declaration files or of the arrays inside a service's events block (aggregates, command targets, accepted senders,
// subscriptions).
const repoRoot = join(import.meta.dirname, '../../..');
const inputs = readInputs(repoRoot);

type Events = { aggregates: string[]; commandTargets: string[]; acceptsCommandsFrom: string[]; subscriptions: unknown[] };

function reordered(files: DeclarationsFile[]): DeclarationsFile[] {
  return [...files].reverse().map((f) => {
    const d = JSON.parse(f.text) as { events?: Events };
    if (d.events) {
      d.events.aggregates = [...d.events.aggregates].reverse();
      d.events.commandTargets = [...d.events.commandTargets].reverse();
      d.events.acceptsCommandsFrom = [...d.events.acceptsCommandsFrom].reverse();
      d.events.subscriptions = [...d.events.subscriptions].reverse();
    }
    return { path: f.path, text: JSON.stringify(d) };
  });
}

/** Adds a second aggregate, a second command target and a second subscription to every events service. */
function widened(files: DeclarationsFile[], flip: boolean): DeclarationsFile[] {
  return files.map((f) => {
    const d = JSON.parse(f.text) as { service: { name: string }; events?: Events };
    if (d.events) {
      const svc = d.service.name;
      const sub = { subscriber: `${svc}.extra`, topic: `ev.${svc}.zz-extra`, mode: 'inTransaction', types: [] as string[] };
      const aggs = [...d.events.aggregates, 'zz-extra'];
      const targets = [...d.events.commandTargets, 'zz-target'];
      const subs = [...d.events.subscriptions, sub];
      d.events.aggregates = flip ? aggs.reverse() : aggs;
      d.events.commandTargets = flip ? targets.reverse() : targets;
      d.events.subscriptions = flip ? subs.reverse() : subs;
    }
    return { path: f.path, text: JSON.stringify(d) };
  });
}

const phase4 = (m: Map<string, string>) =>
  Object.fromEntries(
    [...m].filter(([k]) => k.startsWith('connect/') || k === 'kafka/init.sh' || k === 'platform/index.json' || k === 'compose.services.yaml'),
  );

describe('jit: Phase 4 generated files do not depend on input order', () => {
  it('reversed declaration files and reversed events arrays give the same files', () => {
    const a = phase4(generate(inputs));
    const b = phase4(generate({ ...inputs, declarations: reordered(inputs.declarations ?? []) }));
    expect(Object.keys(a)).toContain('kafka/init.sh');
    expect(b).toEqual(a);
  });

  it('with two aggregates, two command targets and two subscriptions, either order gives the same files', () => {
    const a = phase4(generate({ ...inputs, declarations: widened(inputs.declarations ?? [], false) }));
    const b = phase4(generate({ ...inputs, declarations: widened(inputs.declarations ?? [], true) }));
    expect(a['kafka/init.sh']).toContain('zz-extra');
    expect(b).toEqual(a);
  });
});
