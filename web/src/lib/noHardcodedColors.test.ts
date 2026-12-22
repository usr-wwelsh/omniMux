import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(__dirname, '..');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(svelte|ts)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

const literal = new RegExp(
  [
    '#[0-9a-fA-F]{3,8}(?![\\w-])',
    '\\b(?:rgba?|hsla?)\\(\\s*\\d',
    '(?<![\\w-])(?:white|black)(?![\\w-])',
  ].join('|'),
  'g',
);

function offenders(file: string): string[] {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
  return text
    .split('\n')
    .map((line, i) => ({ line: line.trim(), n: i + 1 }))
    .filter(({ line }) => !line.startsWith('//') && !/href="#/.test(line) && line.match(literal))
    .map(({ line, n }) => `${relative(root, file)}:${n} ${line}`);
}

describe('theming', () => {
  it('keeps color literals out of components and routes', () => {
    const found = sources(root).flatMap(offenders);
    expect(found).toEqual([]);
  });
});
