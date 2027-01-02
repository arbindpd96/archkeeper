import { describe, expect, it } from 'vitest';
import { finding, meter, nextSteps, rows, table } from '../src/cli/look/blocks.js';
import { BUILT, gate, mark } from '../src/cli/look/banner.js';
import { columnsOf, fold, page } from '../src/cli/look/lines.js';
import { MARGIN, type Theme } from '../src/cli/look/theme.js';
import { escapeUnprintable } from '../src/core/text.js';
import {
  asciiColourTheme,
  COLOUR_SEQUENCE,
  colourTheme,
  ESCAPE,
  plainTheme,
  shownLines,
} from './look-helpers.js';

const HOSTILE = {
  'a colour and a cleared screen': '\u001b[31mred\u001b[2J.md',
  'a new window title': 'a\u001b]0;owned\u0007.md',
  'a carriage return': 'safe.md\rhidden.md',
  'a line that looks like a question': 'a.md\n? Overwrite (y/N)',
  'a reversed name': 'gnp.\u202egpj.md',
  'a separator of lines': 'a\u2028? Overwrite (y/N)',
  '300 characters': 'n'.repeat(300),
  '300 wide characters': '店'.repeat(300),
};

const SCREENS: Readonly<Record<string, (theme: Theme, text: string) => string[]>> = {
  gate: (theme, text) =>
    gate(theme, { title: text, inside: (room) => rows(room, [{ label: 'Found', text }]) }, BUILT),
  mark: (theme, text) => mark(theme, 'check', text),
  'rows, as text': (theme, text) => rows(theme, [{ label: 'Found', text }]),
  'rows, as label': (theme, text) => rows(theme, [{ label: text, text: 'found' }]),
  table: (theme, text) => table(theme, ['Part', 'What', 'Where'], [[text, { role: 'strong', text }, text]]),
  finding: (theme, text) =>
    finding(theme, { kind: 'look', word: 'sends', place: text, what: text, meaning: text, remedy: text }),
  steps: (theme, text) => nextSteps(theme, [{ label: text, command: text }]),
  meter: (theme, text) => meter(theme, 50, text),
  fold: (theme, text) => fold(theme, ['The file ', { role: 'strong', text }, ' is gone.']),
};

const THEMES = [40, 60, 80, 120].flatMap((columns) => [
  plainTheme(columns),
  colourTheme(columns),
  asciiColourTheme(columns),
]);

describe.each(Object.entries(SCREENS))('%s', (_, draw) => {
  // A command is the only thing that may be wider than the window, since it stays in one piece.
  const isCommand = (line: string, text: string): boolean =>
    draw === SCREENS.steps && line.trim() === escapeUnprintable(text);

  it.each(Object.entries(HOSTILE))('shows %s harmlessly', (_name, text) => {
    for (const theme of THEMES) {
      const printed = page(draw(theme, text));
      const withoutColours = printed.replaceAll(COLOUR_SEQUENCE, '');

      expect(withoutColours).not.toMatch(/(?!\n)[\p{Cc}\p{Cf}\u2028\u2029]/u);
      for (const line of shownLines(printed)) {
        expect(line).toMatch(/^( {3}|$)/);
        expect(line.trim()).not.toMatch(/^\? Overwrite/);
        if (!isCommand(line, text)) expect(columnsOf(line)).toBeLessThanOrEqual(theme.width + MARGIN);
      }
    }
  });
});

describe('a text that plays with the lines around it', () => {
  it('gets no line of its own by many blanks', () => {
    const text = `a${' '.repeat(70)}Found nothing that runs.`;
    for (const theme of THEMES) {
      const shown = fold(theme, text).join('\n').replaceAll(COLOUR_SEQUENCE, '');
      expect(shown).toMatch(/^a\[70\sblanks\]Found/);
    }
  });

  it('keeps a few marks on a letter, and not the many that paint over other lines', () => {
    expect(fold(plainTheme(80), 'é'.normalize('NFD'))).toEqual(['é'.normalize('NFD')]);
    expect(fold(plainTheme(80), `a${'\u0301'.repeat(200)}b`)).toEqual([`a${'\u0301'.repeat(4)}b`]);
  });

  it('changes no command, which is copied', () => {
    const command = `cd 'a${' '.repeat(20)}b'`;
    expect(fold(plainTheme(80), { role: 'command', text: command })).toEqual([command]);
  });
});

describe('a plain page', () => {
  it('holds no escape sequence whatever the project says', () => {
    for (const draw of Object.values(SCREENS)) {
      for (const text of Object.values(HOSTILE)) {
        expect(page(draw(plainTheme(80), text))).not.toContain(ESCAPE);
      }
    }
  });
});
