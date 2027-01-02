import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { type CheckFacts, checkPage } from '../src/cli/check-screen.js';
import { errorPage } from '../src/cli/error-screen.js';
import { kitSchema } from '../src/cli/update-config.js';
import { BRAND } from '../src/core/brand.js';
import { NEWEST_LINE, npxLine, WORDS } from '../src/core/command-words.js';
import { configSchemaUrl, parseConfig } from '../src/core/config.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { UPDATE } from '../src/core/doctor/kit-fix.js';
import { UsageError } from '../src/core/errors.js';
import { readLock } from '../src/core/lock.js';
import { REPO_ROOT } from './helpers.js';
import { COLOUR_SEQUENCE, colourTheme, plainTheme, shownLines } from './look-helpers.js';

const NAMED: Readonly<Record<string, string>> = {
  NEWEST_LINE,
  UPDATE,
  RELAXED: 'relaxed',
  PERMISSIONS: 'permissions',
};
/** It has the pattern that finds the commands in a sentence, which is no text that names one. */
const PATTERN_FILE = path.join('cli', 'screen.ts');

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

const parsed = (file: string): ts.SourceFile =>
  ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

/** Every node of a file of ours that `pick` makes something of. */
function picked<Found>(file: string, pick: (node: ts.Node) => Found | undefined): Found[] {
  const found: Found[] = [];
  const visit = (node: ts.Node): void => {
    const one = pick(node);
    if (one !== undefined) found.push(one);
    ts.forEachChild(node, visit);
  };
  visit(parsed(file));
  return found;
}

const BY_HAND = /\b(?:npx|git restore|claude plugin) /;
const isCommand = (code: string): boolean => /npxLine\(|NEWEST_LINE/.test(code) || BY_HAND.test(code);

/** A hint that names commands: how the code writes each of them, and what it gives beside the hint to be run. */
interface Hint {
  readonly code: string;
  readonly commands: readonly string[];
  readonly beside: string;
}

// The sentence and what stands beside it: `hint` and `run` of one object, or the arguments of a function that refuses.
function hintParts(node: ts.Node): readonly [hint: ts.Node, beside: readonly ts.Node[]] | undefined {
  if (ts.isPropertyAssignment(node) && node.name.getText() === 'hint') {
    const run = node.parent.properties.filter((one) => one.name?.getText() === 'run');
    return [node.initializer, run];
  }
  if (!ts.isCallExpression(node) || !node.expression.getText().startsWith('refuse')) return undefined;
  const at = node.arguments.findIndex((one) => /\brun |^hint$/.test(one.getText()));
  const hint = node.arguments[at];
  return hint && [hint, node.arguments.slice(at + 1)];
}

function hintsIn(file: string): Hint[] {
  const constants = new Map(
    picked(file, (node) =>
      ts.isVariableDeclaration(node) && node.initializer !== undefined
        ? ([node.name.getText(), node.initializer.getText()] as const)
        : undefined,
    ),
  );
  return picked(file, (node) => {
    const parts = hintParts(node);
    if (parts === undefined) return undefined;
    const [hint, beside] = parts;
    const code = constants.get(hint.getText()) ?? hint.getText();
    const values = [...code.matchAll(/\$\{((?:[^{}]|\{[^{}]*\})*)\}/gu)].map(([, value = '']) => value);
    const commands = values.filter((value) => isCommand(constants.get(value) ?? value));
    const words = code.replaceAll(/\$\{(?:[^{}]|\{[^{}]*\})*\}/gu, '');
    if (BY_HAND.test(words)) commands.push(words);
    return commands.length === 0
      ? undefined
      : { code, commands, beside: beside.map((one) => one.getText()).join(', ') };
  });
}

function textsIn(file: string): Text[] {
  const source = parsed(file);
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
      .filter((file) => file.endsWith('.ts'))
      .map((file) => path.join(REPO_ROOT, folder, file))
      .filter((file) => !file.endsWith(path.join(path.sep, PATTERN_FILE))),
  );
}

const linesOf = (error: unknown): string[] =>
  shownLines(errorPage(plainTheme(200), error, 'update', BRAND)).map((line) => line.trim());

// The remedy of a finding, cut where its colour changes, as a command has one of its own.
function remedyPieces(fix: string): string[] {
  const finding: DoctorFinding = {
    ...{ id: 'MEM-01', severity: 'warn', file: null, line: null, local: false },
    ...{ problem: 'a', why: 'b', fix },
  };
  const facts: CheckFacts = {
    ...{ folder: 'a', isSetUp: true, findings: [finding], problems: 1, isVerbose: false },
    ...{ score: { value: 90, partial: false }, hasUncounted: false },
  };
  return checkPage(colourTheme(400), facts, BRAND).split(COLOUR_SEQUENCE);
}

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
      const report = { file: 'a', location: '', problem: 'b', hint: words, run: commands };
      const lines = linesOf(new UsageError(report));
      return commands.filter((command) => !lines.includes(command)).map((command) => [command, words]);
    });
    expect(broken).toEqual([]);
  });

  it('stands beside each hint that names it, so that no screen has to look for it', () => {
    const hints = sources().flatMap(hintsIn);
    expect(hints.length).toBeGreaterThan(12);
    const missing = hints.filter(({ commands, beside }) => !commands.every((one) => beside.includes(one)));
    expect(missing).toEqual([]);
  });

  it('is found whole in the remedy of a finding, whose sentence is all there is', () => {
    const broken = TEXTS.flatMap(({ words, commands }) => {
      const pieces = remedyPieces(words);
      return commands.filter((command) => !pieces.includes(command)).map((command) => [command, words]);
    });
    expect(broken).toEqual([]);
  });

  it('is written with npxLine in a hint or a fix, so that the tests above see it', () => {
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
