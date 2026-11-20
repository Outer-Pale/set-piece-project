// Checks the two-way trace between docs/chassis/adr and docs/chassis/chassis-requirements.md.
// Fails if a requirement points at a record or source that does not exist, if a record or a
// numbered sub-decision has no requirement, or if an id repeats. Lists requirements with no named check.
// Run from the repo root: node scripts/adr-trace.mjs
import { readFileSync } from 'node:fs';
import { SECTIONS, headings, readAdrs } from './adr-lib.mjs';

const REQUIREMENTS_FILE = 'docs/chassis/chassis-requirements.md';
const ROW = /^\| (REQ-(\d{4})-\d{2}) \| ([^|]+) \| (.+) \| ([^|]+) \|$/;
const NO_CHECK = 'None named';

const adrs = new Map(readAdrs().map((adr) => [adr.number, adr]));
const rows = readFileSync(REQUIREMENTS_FILE, 'utf8')
  .replace(/\r\n/g, '\n')
  .split('\n')
  .map((line) => ROW.exec(line))
  .filter(Boolean)
  .map(([, id, number, source, , check]) => ({ id, number: Number(number), anchor: source.split(' · ')[0].trim(), check: check.trim() }));

function sourceExists(adr, anchor) {
  if (SECTIONS.includes(anchor)) return true;
  if (/^\d+\.\d+$/.test(anchor)) return headings(adr.lines).some((h) => h.title.startsWith(`${anchor} `));
  return adr.lines.some((line) => line.startsWith(`| ${anchor} |`));
}

const problems = [];
const seen = new Set();
for (const row of rows) {
  if (seen.has(row.id)) problems.push(`${row.id}: id is used twice`);
  seen.add(row.id);
  const adr = adrs.get(row.number);
  if (!adr) problems.push(`${row.id}: there is no ADR ${row.number}`);
  else if (isUndrafted(adr)) problems.push(`${row.id}: ${adr.name} has had no ruling yet, so it cannot carry a requirement`);
  else if (!sourceExists(adr, row.anchor)) problems.push(`${row.id}: source "${row.anchor}" is not in ${adr.name}`);
  if (row.check === '') problems.push(`${row.id}: "Verified by" is empty`);
}

// Every record is Proposed while the chassis design is work in progress. Requirements are written only
// for records Harry accepted in drafting; the Status line says so. The rest have none yet.
function isUndrafted(adr) {
  return !adr.lines.some((line) => line.startsWith('- **Status:**') && line.includes('Accepted in drafting'));
}
const proposed = [...adrs.values()].filter(isUndrafted);

for (const adr of adrs.values()) {
  if (isUndrafted(adr)) continue;
  const own = rows.filter((row) => row.number === adr.number);
  if (own.length === 0) problems.push(`${adr.name}: no requirement traces to this record`);
  for (const heading of headings(adr.lines)) {
    const sub = /^(\d+\.\d+) /.exec(heading.title);
    if (sub && !own.some((row) => row.anchor === sub[1])) problems.push(`${adr.name}: sub-decision ${sub[1]} has no requirement`);
  }
}

const unchecked = rows.filter((row) => row.check === NO_CHECK);
console.log(`${rows.length} requirements across ${adrs.size - proposed.length} records accepted in drafting; ${unchecked.length} have no check named in their record.`);
if (proposed.length > 0) console.log(`Skipped ${proposed.length} record(s) with no ruling yet: ${proposed.map((adr) => adr.name.slice(0, 4)).join(', ')}.`);
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Every requirement traces to a record, and every record and sub-decision has a requirement.');
