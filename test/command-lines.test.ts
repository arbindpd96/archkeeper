import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { errorPage } from '../src/cli/error-screen.js';
import { kitSchema } from '../src/cli/update-config.js';
import { BRAND } from '../src/core/brand.js';
import { NEWEST_LINE, npxLine, WORDS } from '../src/core/command-words.js';
import { configSchemaUrl, parseConfig } from '../src/core/config.js';
import { UPDATE } from '../src/core/doctor/kit-fix.js';
import { UsageError } from '../src/core/errors.js';
import { readLock } from '../src/core/lock.js';
import { REPO_ROOT } from './helpers.js';
import { plainTheme, shownLines } from './look-helpers.js';

const NAMED: Readonly<Record<string, string>> = {
  NEWEST_LINE,
  UPDATE,
  RELAXED: 'relaxed',
  PERMISSIONS: 'permissions',
};
/** The pattern that finds the commands, which is no text that names one. */
const PATTERN_FILE = 'command-lines.ts';

/** A text of ours as a person could get it, and the commands in it, each in full. */
interface Text {
  readonly words: string;
  readonly commands: readonly string[];
}

/** A value only the run knows, in the form that the word before it takes. */
function sampleAfter(before: string): string {
  if (before.endsWith('--parts ')) return '-safety,-proof';
  if (before.includes(` ${WORDS.scan} `)) return '<folder>';
  return before.endsWith('--restore ') ? '.claude/hooks/guard-bash.mjs' : 'format-on-edit';
}

function argumentOf(node: ts.Expression, before: string): string {
  if (ts.isStringLiteral(node)) return node.text;
  if (ts.isPropertyAccessExpression(node) && node.expression.getText() === 'WORDS') return node.name.text;
  return NAMED[node.getText()] ?? sampleAfter(before);
}

function commandOf(node: ts.Node): string | undefined {
  if (ts.isIdentifier(node) && ['NEWEST_LINE', 'UPDATE'].includes(node.text)) return NAMED[node.text];
  if (!ts.isCallExpression(node) || node.expression.getText() !== 'npxLine') return undefined;
  return node.arguments.reduce((line, one) => `${line} ${argumentOf(one, `${line} `)}`, npxLine());
}

// What a template adds to a command right behind it, such as ` --restore ${file}`.
function restOf(literal: string, hasValue: boolean): string {
  const [option = ''] = /^(?: --[\w-]+)+/.exec(literal) ?? [];
  return hasValue && literal === `${option} ` && option !== '' ? `${option} ${sampleAfter(literal)}` : option;
}

function textOf(template: ts.TemplateExpression): Text {
  const commands: string[] = [];
  let words = template.head.text;
  template.templateSpans.forEach(({ expression, literal }, i) => {
    const command = commandOf(expression);
    const hasValue = template.templateSpans[i + 1] !== undefined;
    if (command !== undefined) commands.push(`${command}${restOf(literal.text, hasValue)}`);
    words += `${command ?? argumentOf(expression, words)}${literal.text}`;
  });
  return { words, commands };
}

function textsIn(file: string): Text[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: Text[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTemplateExpression(node)) found.push(textOf(node));
    const command = ts.isCallExpression(node) ? commandOf(node) : undefined;
    if (command !== undefined) found.push({ words: `run ${command}, then go on`, commands: [command] });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found.filter(({ commands }) => commands.length > 0);
}

function sources(): string[] {
  return ['src/core', 'src/cli'].flatMap((folder) =>
    readdirSync(path.join(REPO_ROOT, folder), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && file !== PATTERN_FILE)
      .map((file) => path.join(REPO_ROOT, folder, file)),
  );
}

const linesOf = (error: unknown): string[] =>
  shownLines(errorPage(plainTheme(200), error, 'update', BRAND)).map((line) => line.trim());

const TEXTS = sources().flatMap(textsIn);

describe('every command that a text of ours names', () => {
  it('is found in the source, the hints of checks and errors among them', () => {
    const all = TEXTS.flatMap(({ commands }) => commands);
    expect(all.length).toBeGreaterThan(60);
    expect(all).toEqual(
      expect.arrayContaining([
        NEWEST_LINE,
        npxLine('setup', '--yes', '--permissions', 'relaxed'),
        npxLine('setup', '--parts', '-safety,-proof'),
        npxLine('update', '--restore', '.claude/hooks/guard-bash.mjs'),
      ]),
    );
  });

  it('has a line of its own, whole, where the text is the way out of an error', () => {
    const broken = TEXTS.flatMap(({ words, commands }) => {
      const lines = linesOf(new UsageError({ file: 'a', location: '', problem: 'b', hint: words }));
      return commands.filter((command) => !lines.includes(command)).map((command) => [command, words]);
    });
    expect(broken).toEqual([]);
  });

  it('is written with npxLine in a hint or a fix, so that the two tests above see it', () => {
    const byHand = sources().filter((file) =>
      /\b(?:hint|fix)(?:: | = )[^\n]*npx \$\{/.test(readFileSync(file, 'utf8')),
    );
    expect(byHand).toEqual([]);
  });
});

describe('an older version in a project that a newer one set up', () => {
  const kit = { name: BRAND.npmName, version: '0.4.0' };
  const lock = { lockfileVersion: 1, kit: { ...kit, version: '9.0.0' } };
  it.each([
    ['the config', () => parseConfig('{"version": 99, "preset": "small"}')],
    [
      "the config's $schema",
      () => kitSchema(JSON.stringify({ $schema: configSchemaUrl('9.0.0') }), '0.4.0', BRAND),
    ],
    ["the lock's format", () => readLock('{"lockfileVersion": 99}', kit)],
    ["the lock's version", () => readLock(JSON.stringify(lock), kit)],
  ])('gives the line that opens the newest, to copy whole, for %s', (_, read) => {
    let thrown: unknown;
    try {
      read();
    } catch (error) {
      thrown = error;
    }
    const lines = linesOf(thrown);
    expect(lines.slice(lines.indexOf(NEWEST_LINE) - 1)).toEqual(['To upgrade, run:', NEWEST_LINE]);
  });
});
