// Shared helpers for the ADR scripts.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const ADR_DIR = 'docs/chassis/adr';
export const REFERENCE_DIR = 'docs/chassis/adr/reference';
export const COMBINED_FILE = 'docs/chassis/adr-combined.md';
export const SECTIONS = ['Status', 'Context', 'Decision', 'Consequences'];
// Numbers that were proposed and then removed. Any other gap in the sequence is an error.
export const KNOWN_GAPS = new Map([[17, 'App manifest: removed by Harry on 17 Nov 2026, to be revisited later']]);

const ADR_FILE = /^(\d{4})-[a-z0-9-]+\.md$/;

export function listMarkdown(dir) {
  return readdirSync(dir).filter((name) => name.endsWith('.md') && name !== 'README.md').sort();
}

export function readAdrs(dir = ADR_DIR) {
  return listMarkdown(dir).map((name) => {
    const text = readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n');
    const match = ADR_FILE.exec(name);
    return { name, number: match ? Number(match[1]) : null, text, lines: text.split('\n') };
  });
}

// Headings outside fenced code blocks, as { level, title, line }.
export function headings(lines) {
  const found = [];
  let inFence = false;
  lines.forEach((text, index) => {
    if (text.startsWith('```')) inFence = !inFence;
    const match = inFence ? null : /^(#{1,6}) (.+)$/.exec(text);
    if (match) found.push({ level: match[1].length, title: match[2].trim(), line: index + 1 });
  });
  return found;
}

export function demoteHeadings(text) {
  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (line.startsWith('```')) inFence = !inFence;
      return !inFence && /^#{1,5} /.test(line) ? `#${line}` : line;
    })
    .join('\n');
}
