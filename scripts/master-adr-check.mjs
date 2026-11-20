// Fails if a record in docs/adr breaks the master format, cites something that does not exist,
// has no fitness function, or reads as a conversation instead of a decision record.
// Run from the repo root: node scripts/master-adr-check.mjs [dir]
// The optional dir lets the self-test point it at a broken fixture.
// These are pattern checks. They catch drift and common mistakes in a record; they cannot judge
// whether a rule is right, or stop an author who sets out to get round them.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ADR_DIR as CHASSIS_DIR, SECTIONS, headings, listMarkdown, readAdrs } from './adr-lib.mjs';

export const MASTER_DIR = 'docs/adr';
// Pages in the folder that are not decision records. Their citations are still checked.
const NOT_RECORDS = new Set(['scenarios.md', 'fitness-functions.md', 'consistency.md', 'readiness.md']);
const STATUS_LINE = /^- \*\*Status:\*\* (Proposed|Accepted|Rejected|Deprecated|Superseded by ADR \d{4})\b.*\d{1,2} [A-Z][a-z]{2} \d{4}/;
const REQUIRED_FIELDS = ['Status', 'Level', 'Serves', 'Reversal cost', 'Chassis records affected'];
const LEVELS = /^- \*\*Level:\*\* (Architecture|Convention)\b/;
const ENFORCEMENT = new Set(['Block', 'Warn', 'Review', 'Block the release']);
// A decision record states decisions. It does not narrate who said what to whom.
const CONVERSATIONAL = [/\bI (advised|believe|recommend|suggest|think|have|would|am)\b/, /\bWe (advise|believe|recommend|suggest|think)\b/, /\b[Yy]ou(r)?\b/, /\bHarry\b/, /\bLocked in\b/i, /\bSay so if\b/];
const RULE_ID = /\bR-\d{2}\.\d+\b/g;
const FUNCTION_ID = /\bFF-\d{2}\.\d+\b/g;
const SCENARIO_ID = /(?<![A-Za-z-])[SC]-\d+\b/g;

// Every record a piece of text cites, with the rule ids named straight after each:
// "ADRs 0011, R-11.8 and 0022, R-22.11" is two records with one rule apiece.
export function citations(text) {
  const found = [];
  for (const match of text.matchAll(/(chassis )?ADRs? (?=\d{4})/gi)) {
    let rest = text.slice(match.index + match[0].length);
    let current = null;
    for (;;) {
      const token = /^(\d{4}|R-\d{2}\.\d+)/.exec(rest);
      if (!token) break;
      if (/^\d{4}$/.test(token[1])) {
        current = { chassis: Boolean(match[1]), number: token[1], rules: [] };
        found.push(current);
      } else if (current) current.rules.push(token[1]);
      rest = rest.slice(token[1].length);
      const join = /^(, | and | to )/.exec(rest);
      if (!join) break;
      rest = rest.slice(join[1].length);
    }
  }
  return found;
}

function scenarioIds(dir) {
  const file = join(dir, 'scenarios.md');
  if (!existsSync(file)) return null;
  return new Set(readFileSync(file, 'utf8').match(/^\| ([SC]-\d+) \|/gm)?.map((row) => row.slice(2, -2)) ?? []);
}

function sectionBody(adr, title) {
  const top = headings(adr.lines).filter((h) => h.level === 2);
  const index = top.findIndex((h) => h.title === title);
  if (index < 0) return [];
  const end = index + 1 < top.length ? top[index + 1].line - 1 : adr.lines.length;
  return adr.lines.slice(top[index].line, end);
}

// Rows of the table under a "### <title>" heading, as arrays of trimmed cells, without the header.
export function tableUnder(adr, title) {
  const all = headings(adr.lines);
  const start = all.find((h) => h.level === 3 && h.title === title);
  if (!start) return [];
  const next = all.find((h) => h.line > start.line && h.level <= 3);
  const body = adr.lines.slice(start.line, next ? next.line - 1 : adr.lines.length);
  return body
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
}

export function ruleIds(adr) {
  return [...adr.text.matchAll(/^\| (R-\d{2}\.\d+) \|/gm)].map((match) => match[1]);
}

// Every id, record number and local file a page cites must exist.
function checkCitations(page, known, dir) {
  const problems = [];
  const fail = (line, message) => problems.push(`${page.name}: line ${line}: ${message}`);
  page.lines.forEach((text, index) => {
    const line = index + 1;
    for (const id of text.match(RULE_ID) ?? []) if (!known.rules.has(id)) fail(line, `cites ${id}, which is not a rule in any record`);
    for (const id of text.match(FUNCTION_ID) ?? []) if (!known.functions.has(id)) fail(line, `cites ${id}, which is not a fitness function in any record`);
    if (known.scenarios) {
      for (const id of text.match(SCENARIO_ID) ?? []) if (!known.scenarios.has(id)) fail(line, `cites ${id}, which is not on scenarios.md`);
    }
    for (const cited of citations(text)) {
      const pool = cited.chassis ? known.chassis : known.numbers;
      if (pool && !pool.has(Number(cited.number))) fail(line, `cites ${cited.chassis ? 'chassis ' : ''}ADR ${cited.number}, which does not exist`);
      // "ADR 0022, R-10.4" names a rule under a record it does not belong to.
      for (const rule of cited.chassis ? [] : cited.rules) {
        if (rule.slice(2, 4) !== cited.number.slice(2)) fail(line, `cites ${rule}, which is not a rule of ADR ${cited.number}`);
      }
    }
    if (known.tensions) {
      for (const id of text.match(/\bT-\d+\b/g) ?? []) if (!known.tensions.has(id)) fail(line, `cites ${id}, which is not a tension in consistency.md`);
    }
    const files = [...text.matchAll(/`(evidence\/[^`*<>]+)`/g), ...text.matchAll(/\]\((?!https?:|#)([^)]+)\)/g)].map((match) => match[1]);
    for (const file of files) if (!existsSync(join(dir, file))) fail(line, `cites ${file}, which does not exist`);
    // A command or path from the repository root, such as `node scripts/x.mjs` or `python docs/adr/evidence/models/y.py`.
    for (const match of text.matchAll(/`(?:node |python |bash )?((?:scripts|docs)\/[^`\s<>*]+\.(?:mjs|py|sh|md|json|yaml))/g)) {
      if (!existsSync(match[1])) fail(line, `cites ${match[1]}, which does not exist`);
    }
  });
  return problems;
}

function checkAdr(adr, known) {
  const problems = [];
  const fail = (message) => problems.push(`${adr.name}: ${message}`);
  const padded = String(adr.number).padStart(4, '0');
  const short = padded.slice(2);

  const all = headings(adr.lines);
  if (all.filter((h) => h.level === 1).length !== 1 || !all[0]?.title.startsWith(`ADR ${padded} · `)) {
    fail(`must start with one title of the form "# ADR ${padded} · <title>"`);
  }
  const top = all.filter((h) => h.level === 2).map((h) => h.title);
  if (top.join('|') !== SECTIONS.join('|')) {
    fail(`second-level sections must be exactly ${SECTIONS.join(', ')}; found ${top.join(', ') || 'none'}`);
    return problems;
  }

  const status = sectionBody(adr, 'Status');
  if (!status.some((line) => STATUS_LINE.test(line))) fail('Status needs a line "- **Status:** <state>, <d Mon yyyy>"');
  for (const field of REQUIRED_FIELDS) {
    if (!status.some((line) => line.startsWith(`- **${field}:**`))) fail(`Status is missing the "${field}" field`);
  }
  if (!status.some((line) => LEVELS.test(line))) fail('Level must be Architecture or Convention');

  adr.lines.forEach((line, index) => {
    for (const pattern of CONVERSATIONAL) {
      if (pattern.test(line)) fail(`line ${index + 1}: reads as a conversation (${pattern.source})`);
    }
    // An id that is decorated or nearly right escapes every other check, so refuse it.
    const first = /^\| ([^|]*?) \|/.exec(line)?.[1] ?? '';
    if (/^\W*(R|FF)\W{0,2}\d/u.test(first) && !/^(R|FF)-\d{2}\.\d+$/.test(first)) {
      fail(`line ${index + 1}: "${first}" is not a plain rule or fitness function id`);
    }
  });

  ruleIds(adr).forEach((id, index) => {
    if (id.slice(2, 4) !== short) fail(`rule ${id} does not belong to ADR ${padded}`);
    if (Number(id.slice(5)) !== index + 1) fail(`rule ${id} is out of sequence (expected .${index + 1})`);
  });

  const functions = tableUnder(adr, 'Fitness functions');
  const live = status.some((line) => /^- \*\*Status:\*\* (Accepted|Proposed)/.test(line));
  if (live && functions.length === 0) fail('a record that is not deprecated or superseded needs at least one row under "### Fitness functions"');
  functions.forEach((cells, index) => {
    if (cells.length !== 4 || cells.some((cell) => cell === '')) return fail(`fitness function row ${index + 1} must have 4 filled cells: ID, Checks, How and where, On failure`);
    if (cells[0] !== `FF-${short}.${index + 1}`) fail(`fitness function "${cells[0]}" should be FF-${short}.${index + 1}`);
    if (!ENFORCEMENT.has(cells[3])) fail(`${cells[0]}: "On failure" must be one of ${[...ENFORCEMENT].join(', ')}`);
    if (!/\bR-\d{2}\.\d+\b/.test(cells[1]) && !/(?<![A-Za-z-])S-\d+\b/.test(cells[1])) fail(`${cells[0]} names no rule and no scenario`);
    // "Checks" is the ids, a colon, then what must be true. A cell that only mentions a rule in passing checks nothing.
    else if (!/^(S-\d+|R-\d{2}\.\d+)[^:]{0,120}: \S.{20,}/.test(cells[1])) fail(`${cells[0]}: "Checks" must be "<rule or scenario ids>: <what must be true>"`);
    if (/^Review checklist/.test(cells[2]) !== (cells[3] === 'Review')) fail(`${cells[0]}: a review checklist item and "Review" go together`);
    if (cells.some((cell) => /\b(TBD|TBC|TODO|FIXME)\b|\?\?\?/i.test(cell))) fail(`${cells[0]} holds a placeholder, not a check`);
    // A check that blocks or warns is run by something. "Someone reads the code" belongs on the review checklist.
    // A check done by eye is a review item, whatever tool words sit beside it.
    else if (cells[3] !== 'Review' && /\b(by eye|glances?|eyeballs?|reads? the code|looks? (over|at|through)|now and then|by the builder|by the owner|the (owner|builder) (looks|reads|checks|tests|reviews)|someone)\b/i.test(cells[2])) {
      fail(`${cells[0]} names no tool or method that could fail; if a person has to judge it, it is a review item`);
    }
    // A command in backticks counts only where the cell also says when it runs: "glances at `X`" names no check.
    else if (cells[3] !== 'Review' && !(/`/.test(cells[2]) && /\bon every\b|\bnightly\b|\bscheduled\b|\bbefore (a|each|the first) release\b/i.test(cells[2])) && !/\.(mjs|py|sh|ya?ml)\b|\b(tests?|scripts?|lint|generator|query|scan|job|rule set|alert conditions?|workflow|suite|validation|CI|apply's|type-level check|compile time|squawk)\b/i.test(cells[2])) {
      fail(`${cells[0]} names no tool or method that could fail; if a person has to judge it, it is a review item`);
    }
  });

  // Every rule is named by a check, or listed with a reason under "Rules with no check". Never neither, never both.
  const start = all.find((h) => h.level === 3 && h.title === 'Rules with no check');
  const next = start && all.find((h) => h.line > start.line && h.level <= 3);
  // A rule has an id and a row. A bullet under a "Rules" heading is a rule that no check can be held to.
  all.filter((h) => h.level === 3 && /^Rules(:|$)/.test(h.title)).forEach((heading) => {
    const end = all.find((h) => h.line > heading.line && h.level <= 3);
    adr.lines.slice(heading.line, end ? end.line - 1 : adr.lines.length).forEach((line) => {
      if (line.trim() !== '' && !line.startsWith('|')) fail(`"${line.trim().slice(0, 60)}" is under "${heading.title}" with no id; a rule needs an id and a row`);
    });
  });
  const excusedLines = start ? adr.lines.slice(start.line, next ? next.line - 1 : adr.lines.length) : [];
  const excused = new Set(excusedLines.join(' ').match(RULE_ID) ?? []);
  // An excuse is a reason, not a bare id.
  for (const line of excusedLines) {
    const words = new Set((line.replace(RULE_ID, '').replace(FUNCTION_ID, '').match(/[A-Za-z]{2,}/g) ?? []).map((word) => word.toLowerCase()));
    if (/\bR-\d{2}\.\d+\b/.test(line) && words.size < 6) fail(`"${line.trim()}" lists a rule under "Rules with no check" without a reason`);
  }
  const uncovered = new Set(uncoveredRules(adr));
  for (const id of uncovered) if (!excused.has(id)) fail(`${id} is named by no fitness function and is not listed under "Rules with no check"`);
  for (const id of excused) if (!uncovered.has(id)) fail(`${id} is listed under "Rules with no check" but a fitness function names it`);

  if (!all.some((h) => h.level === 3 && h.title === 'Revisit when')) fail('needs a "### Revisit when" subsection');
  return problems;
}

// The README's table must show each record's level and state as the record itself gives them.
function checkIndex(dir, records) {
  const file = join(dir, 'README.md');
  if (!existsSync(file)) return [];
  const problems = [];
  const rows = new Map();
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\| \[(\d{4})\]\([^)]+\) \| [^|]+ \| (Architecture|Convention) \| \**(Accepted|Proposed|Rejected|Deprecated|Superseded)([^|]*)\|/.exec(line);
    if (match && rows.has(Number(match[1]))) problems.push(`README.md: ADR ${match[1]} has more than one row`);
    // The state stands alone: a note such as "; lists proposed" outlives the ruling that settled it.
    if (match && match[4].replace(/\*/g, '').trim()) problems.push(`README.md: ADR ${match[1]} is shown as "${match[3]}${match[4].trim()}"; give the state alone`);
    if (match) rows.set(Number(match[1]), { level: match[2], state: match[3] });
  }
  for (const adr of records) {
    const padded = String(adr.number).padStart(4, '0');
    const row = rows.get(adr.number);
    if (!row) {
      problems.push(`README.md: no row for ADR ${padded}`);
      continue;
    }
    const level = /^- \*\*Level:\*\* (\w+)/m.exec(adr.text)?.[1];
    const state = /^- \*\*Status:\*\* (\w+)/m.exec(adr.text)?.[1];
    if (level !== row.level) problems.push(`README.md: ADR ${padded} is shown as ${row.level}, and the record says ${level}`);
    if (state !== row.state) problems.push(`README.md: ADR ${padded} is shown as ${row.state}, and the record says ${state}`);
  }
  return problems;
}

// Rules that no fitness function in the record names. Reported, not failed: some rules are definitions.
export function uncoveredRules(adr) {
  const checked = new Set();
  for (const cells of tableUnder(adr, 'Fitness functions')) {
    // Only the ids a check is about count: those in a list that ends with a colon. A rule mentioned in passing is not checked.
    for (const group of (cells[1] ?? '').matchAll(/((?:(?:S-\d+|R-\d{2}\.\d+)(?:, | and | to )?)+):/g)) {
      const text = group[1];
      for (const id of text.match(RULE_ID) ?? []) checked.add(id);
      // "R-22.7 to R-22.9" names every rule in between.
      for (const range of text.matchAll(/\bR-(\d{2})\.(\d+) to R-\1\.(\d+)\b/g)) {
        for (let n = Number(range[2]); n <= Number(range[3]); n++) checked.add(`R-${range[1]}.${n}`);
      }
    }
  }
  return ruleIds(adr).filter((id) => !checked.has(id));
}

export function readMaster(dir = MASTER_DIR) {
  return readAdrs(dir).filter((adr) => !NOT_RECORDS.has(adr.name));
}

function main() {
  const dir = process.argv[2] ?? MASTER_DIR;
  const pages = readAdrs(dir);
  const adrs = pages.filter((page) => !NOT_RECORDS.has(page.name));
  const problems = adrs.filter((adr) => adr.number === null).map((adr) => `${adr.name}: file name must be NNNN-kebab-case.md`);
  const records = adrs.filter((adr) => adr.number !== null);
  const numbers = new Set(records.map((adr) => adr.number));
  const known = {
    numbers,
    chassis: existsSync(CHASSIS_DIR)
      ? new Set(listMarkdown(CHASSIS_DIR).map((name) => Number(name.slice(0, 4))).filter(Number.isInteger))
      : null,
    scenarios: scenarioIds(dir),
    rules: new Set(records.flatMap(ruleIds)),
    tensions: existsSync(join(dir, 'consistency.md'))
      ? new Set(readFileSync(join(dir, 'consistency.md'), 'utf8').match(/^\| T-\d+ \|/gm)?.map((row) => row.slice(2, -2)) ?? [])
      : null,
    functions: new Set(records.flatMap((adr) => tableUnder(adr, 'Fitness functions').map((cells) => cells[0]))),
  };
  if (!known.scenarios) problems.push(`${dir}/scenarios.md is missing`);
  for (let n = 1; n <= Math.max(0, ...numbers); n++) {
    if (!numbers.has(n)) problems.push(`ADR ${n} is missing`);
  }
  problems.push(...records.flatMap((adr) => checkAdr(adr, known)));
  problems.push(...checkIndex(dir, records));
  // The generated register repeats the records, so only hand-written pages are checked for citations.
  const readme = existsSync(join(dir, 'README.md')) ? [{ name: 'README.md', lines: readFileSync(join(dir, 'README.md'), 'utf8').split(/\r?\n/) }] : [];
  // The workflows cite rules and checks in their comments, so they are read for ids that do not exist.
  const workflows = dir === MASTER_DIR && existsSync('.github/workflows')
    ? readdirSync('.github/workflows').filter((name) => /\.ya?ml$/.test(name))
      .map((name) => ({ name: `.github/workflows/${name}`, lines: readFileSync(join('.github/workflows', name), 'utf8').split(/\r?\n/) }))
    : [];
  for (const page of [...pages.filter((p) => p.name !== 'fitness-functions.md'), ...readme, ...workflows]) {
    problems.push(...checkCitations(page, known, dir));
  }
  // Rules that wait for a ruling: every rule of a proposed record, and any rule an accepted record's
  // status line names in a sentence that says "proposed".
  const proposed = new Set();
  for (const adr of records) {
    const status = adr.lines.find((line) => line.startsWith('- **Status:**')) ?? '';
    if (/^- \*\*Status:\*\* Proposed/.test(status)) {
      ruleIds(adr).forEach((id) => proposed.add(id));
      proposed.add(String(adr.number).padStart(4, '0'));
    }
    for (const sentence of status.split(/\. |; /)) {
      if (!/proposed|provisional/i.test(sentence)) continue;
      (sentence.match(/R-\d{2}\.\d+/g) ?? []).forEach((id) => proposed.add(id));
      // "R-22.9 to R-22.11" names every rule in between.
      for (const range of sentence.matchAll(/\bR-(\d{2})\.(\d+) to R-\1\.(\d+)\b/g)) {
        for (let n = Number(range[2]); n <= Number(range[3]); n++) proposed.add(`R-${range[1]}.${n}`);
      }
    }
  }
  // The tension table names records by bare number in its "Between" column.
  for (const page of pages.filter((p) => p.name === 'consistency.md')) {
    page.lines.forEach((text, index) => {
      const row = /^\| (T-\d+) \|[^|]*\|[^|]*\| (Closed|Accepted) \| ([^|]*) \|/.exec(text);
      // What settles it: the rules it names, and any record it names by bare number.
      // A four-digit number counts only when it is a record's: "2026" in a date is not one.
      const settlingRules = row ? row[3].match(/R-\d{2}\.\d+/g) ?? [] : [];
      // "R-22.13 to R-22.15" names every rule in between.
      for (const range of (row ? row[3] : '').matchAll(/\bR-(\d{2})\.(\d+) to R-\1\.(\d+)\b/g)) {
        for (let n = Number(range[2]); n <= Number(range[3]); n++) settlingRules.push(`R-${range[1]}.${n}`);
      }
      // Where it names rules, the rules decide. A record's bare number counts only where no rule is named.
      const settledBy = settlingRules.length > 0 || !row ? settlingRules
        : (row[3].replace(/FF-\d{2}\.\d+/g, '').match(/\b\d{4}\b/g) ?? []).filter((n) => numbers.has(Number(n)));
      // A tension settled only by rules that are not yet ruled is not settled yet.
      // One unruled rule among several is enough: the tension stays open on that part until it is ruled.
      const unruled = [...new Set(settledBy)].filter((id) => proposed.has(id));
      if (unruled.length > 0) {
        problems.push(`${page.name}: line ${index + 1}: ${row[1]} is ${row[2]}, but ${unruled.join(', ')} that it rests on is still proposed; its state is "${row[2]} if ruled"`);
      }
      const between = /^\| T-\d+ \| ([^|]*) \|/.exec(text)?.[1] ?? '';
      const state = /^\| T-\d+ \|[^|]*\|[^|]*\| ([^|]*) \|/.exec(text)?.[1];
      if (state !== undefined && !['Closed', 'Closed if ruled', 'Accepted', 'Accepted if ruled', 'Open'].includes(state)) {
        problems.push(`${page.name}: line ${index + 1}: state must be Closed, Closed if ruled, Accepted, Accepted if ruled or Open, not "${state}"`);
      }
      for (const cited of between.match(/\b\d{4}\b/g) ?? []) {
        if (!numbers.has(Number(cited))) problems.push(`${page.name}: line ${index + 1}: names record ${cited}, which does not exist`);
      }
    });
  }

  const uncovered = records.flatMap(uncoveredRules);
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    console.error(`\n${problems.length} problem(s) in ${records.length} records.`);
    process.exit(1);
  }
  console.log(`${records.length} records pass the master format check.`);
  console.log(`${known.rules.size} rules; ${uncovered.length} have no check of their own, each listed with its reason: ${uncovered.join(', ')}.`);
}

if (process.argv[1]?.endsWith('master-adr-check.mjs')) main();
