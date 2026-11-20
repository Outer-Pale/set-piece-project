// Fails if any record in docs/chassis/adr breaks the agreed format (Nygard, with numbered sub-decisions).
// Run from the repo root: node scripts/adr-check.mjs
import { KNOWN_GAPS, SECTIONS, headings, readAdrs } from './adr-lib.mjs';

const STATUS_LINE = /^- \*\*Status:\*\* (Proposed|Accepted|Rejected|Deprecated|Superseded by ADR \d{4})\b.*\d{1,2} [A-Z][a-z]{2} \d{4}/;
const REQUIRED_FIELDS = ['Status', 'Batch', 'Reversal cost'];

function checkAdr(adr) {
  const problems = [];
  const fail = (message) => problems.push(`${adr.name}: ${message}`);
  if (adr.number === null) return [`${adr.name}: file name must be NNNN-kebab-case.md`];

  const all = headings(adr.lines);
  const padded = String(adr.number).padStart(4, '0');
  const titles = all.filter((h) => h.level === 1);
  if (titles.length !== 1 || all[0].level !== 1 || !all[0].title.startsWith(`ADR ${padded} · `)) {
    fail(`must start with one title of the form "# ADR ${padded} · <title>"`);
  }

  const top = all.filter((h) => h.level === 2);
  if (top.map((h) => h.title).join('|') !== SECTIONS.join('|')) {
    fail(`second-level sections must be exactly ${SECTIONS.join(', ')} in that order; found ${top.map((h) => h.title).join(', ') || 'none'}`);
    return problems;
  }

  top.forEach((section, index) => {
    const end = index + 1 < top.length ? top[index + 1].line - 1 : adr.lines.length;
    const body = adr.lines.slice(section.line, end);
    if (!body.some((line) => line.trim() !== '')) fail(`section "${section.title}" is empty`);
    if (section.title !== 'Status') return;
    if (!body.some((line) => STATUS_LINE.test(line))) fail('Status needs a line "- **Status:** <state>, <d Mon yyyy>"');
    for (const field of REQUIRED_FIELDS) {
      if (!body.some((line) => line.startsWith(`- **${field}`))) fail(`Status is missing the "${field}" field`);
    }
  });

  all.slice(1).forEach((heading, index) => {
    if (heading.level > all[index].level + 1) fail(`line ${heading.line}: heading level jumps from ${all[index].level} to ${heading.level}`);
  });

  const subDecisions = all.map((h) => /^(\d+)\.(\d+) /.exec(h.title)).filter(Boolean);
  subDecisions.forEach((match, index) => {
    if (Number(match[1]) !== adr.number) fail(`sub-decision ${match[1]}.${match[2]} does not belong to ADR ${padded}`);
    if (Number(match[2]) !== index + 1) fail(`sub-decision ${match[1]}.${match[2]} is out of sequence (expected .${index + 1})`);
  });
  return problems;
}

function checkSequence(adrs) {
  const numbers = adrs.map((adr) => adr.number).filter((n) => n !== null);
  const problems = [];
  const seen = new Set();
  for (const n of numbers) {
    if (seen.has(n)) problems.push(`ADR number ${n} is used twice`);
    seen.add(n);
  }
  for (let n = 1; n <= Math.max(...numbers); n++) {
    if (!seen.has(n) && !KNOWN_GAPS.has(n)) problems.push(`ADR ${n} is missing and is not a recorded gap`);
    if (seen.has(n) && KNOWN_GAPS.has(n)) problems.push(`ADR ${n} exists but is still listed as a gap`);
  }
  return problems;
}

const adrs = readAdrs();
const problems = [...adrs.flatMap(checkAdr), ...checkSequence(adrs)];
if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s) in ${adrs.length} records.`);
  process.exit(1);
}
console.log(`${adrs.length} records pass the format check.`);
