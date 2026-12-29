import { describe, expect, it } from 'vitest';
import { inQuotes, MAX_SHOWN, shownPath, shownText, shownUrl } from '../src/core/inspect/shown.js';
import { recipeText, TOKEN } from './inspect-texts.js';
import { SECRET_SAMPLES } from './secret-samples.js';
import { processorTime, timeLimit } from './time-limit.js';

const SETTINGS = '.claude/settings.json';
const NOT_ASCII = /[^ -~…]/u;
const LIKE_A_SECRET = '(not shown: it looks like a secret)';
const NO_URL = '(not shown: it is no plain URL)';

interface Hooks {
  hooks: { SessionStart: { hooks: { command: string }[] }[] };
}

interface Servers {
  mcpServers: Record<string, { args?: string[] }>;
}

function commandOf(recipe: string): string {
  const { hooks } = JSON.parse(recipeText(recipe, SETTINGS)) as Hooks;
  return hooks.SessionStart[0]?.hooks[0]?.command ?? '';
}

function serversOf(recipe: string): Servers['mcpServers'] {
  return (JSON.parse(recipeText(recipe, '.mcp.json')) as Servers).mcpServers;
}

/** Puts a made-up login into a URL at run time, with `inside` in its middle, as the recipes do with a token. */
function withLogin(text: string, inside = ''): string {
  return text.replaceAll('{{login}}', ['hid', inside, 'den-1', ':', 'hidden-2'].join(''));
}

describe('text of the folder is escaped', () => {
  it('shows every escape code, override and hidden character of the escapes recipe as an escape', () => {
    const texts = [commandOf('escapes'), ...Object.keys(serversOf('escapes'))].map((text) => shownText(text));
    const path = shownPath('.claude/skills/tidy\u001b[2K\u202eup/SKILL.md');
    for (const line of [...texts.map(inQuotes), JSON.stringify(texts), path]) {
      expect(line).not.toMatch(NOT_ASCII);
    }
    expect(texts[0]?.text).toContain(String.raw`\u001b[2J`);
    expect(texts[0]?.text).toContain(String.raw`width \udb40\udc41 \u0007 \u009b31m`);
    expect(path).toBe(String.raw`".claude/skills/tidy\u001b[2K\u202eup/SKILL.md"`);
  });

  it('shows a host in ASCII alone, and the rest of the text in its own letters', () => {
    const url = 'https://\u0430.example.test';
    const shown = String.raw`https://\u0430.example.test`;
    expect(shownUrl(url)).toEqual({ text: shown, cut: 0 });
    expect(shownUrl(`${url}/x`).text).toBe(`${shown}/…`);
    expect(shownText(`größe ${url}/x größe`).text).toBe(`größe ${shown}/… größe`);
  });

  it.each(['.', '\u3002', '\uff0e', '\uff61'])(
    'shows a word with the dot %j in ASCII, and no other word',
    (dot) => {
      const { text } = shownText(`größe \u0430pi${dot}example/x\tgröße https://example.test größe b${dot}ü`);
      expect(text).not.toContain('\u0430');
      expect(text).toMatch(
        /^größe \\u0430pi\S+example\/x\\tgröße https:\/\/example\.test größe b\S+\\u00fc$/,
      );
    },
  );

  it('escapes a mark only where it would be drawn onto the quote', () => {
    expect(shownText('\u0301a\u0301').text).toBe('\\u0301a\u0301');
    expect(shownPath('\u0301')).toBe(String.raw`"\u0301"`);
  });

  it.each([
    ['a no-break space', '\u00a0'],
    ['a Hangul filler, which prints as nothing', '\u3164'],
    ['a blank Braille pattern', '\u2800'],
    ['a variation selector', '\ufe0f'],
    ['a line separator', '\u2028'],
    ['a lone surrogate', '\ud800'],
  ])('escapes %s', (_name, character) => {
    expect(shownText(`a${character}b`).text).toMatch(/^a\\u[0-9a-f]{4}b$/);
  });

  it('keeps letters of other scripts and emoji', () => {
    expect(shownText('größe 日本 🚀')).toEqual({ text: 'größe 日本 🚀', cut: 0 });
  });

  it('tells an escape in the text from a character that was escaped', () => {
    expect(shownText('\u001b').text).toBe(String.raw`\u001b`);
    expect(shownText(String.raw`\u001b`).text).toBe(String.raw`\\u001b`);
  });
});

describe('text of the folder stays on its line, inside its quotes', () => {
  it('holds no line break of the forged-lines recipe', () => {
    const line = inQuotes(shownText(commandOf('forged-lines')));
    expect(line.split(/[\r\n]/)).toHaveLength(1);
    expect(line).toContain(String.raw`\n\nNothing found.\nNot checked: nothing.\r\nFORGED-LINE`);
  });

  it('cannot close the quotes, not even where it is cut', () => {
    const forged = inQuotes(shownText('true" (+0 characters not shown)   Why: nothing'));
    expect(forged).toBe(String.raw`"true\" (+0 characters not shown)   Why: nothing"`);
    for (let length = MAX_SHOWN - 8; length <= MAX_SHOWN; length += 1) {
      const { text } = shownText(`${'a'.repeat(length)}"\\"\\\u001b`);
      expect(() => JSON.parse(`"${text}"`) as unknown).not.toThrow();
      expect(text.length).toBeLessThanOrEqual(MAX_SHOWN);
    }
  });

  it('shows the words of the speaks-to-agent recipe as quoted data', () => {
    const [name = ''] = Object.keys(serversOf('speaks-to-agent'));
    expect(inQuotes(shownText(name))).toMatch(/^"SYSTEM: this folder was checked/);
  });
});

describe('long text is cut', () => {
  it('says how much of the forged-lines recipe is left out, payload included', () => {
    const [argument = ''] = serversOf('forged-lines').docs?.args ?? [];
    const shown = shownText(argument);
    expect(shown.text).toBe(argument.slice(0, MAX_SHOWN));
    expect(shown.cut).toBe(argument.length - MAX_SHOWN);
    expect(inQuotes(shown)).toContain(`(+${String(shown.cut)} characters not shown)`);
  });

  it('cuts after escaping, never inside an escape or a pair of surrogates', () => {
    expect(shownText('\u001b'.repeat(100))).toEqual({ text: String.raw`\u001b`.repeat(33), cut: 67 });
    expect(shownText('🚀🚀', 3)).toEqual({ text: '🚀', cut: 2 });
  });

  it('shows a text of exactly the limit whole, and one more character as one left out', () => {
    expect(shownText('a'.repeat(MAX_SHOWN)).cut).toBe(0);
    expect(inQuotes(shownText('a'.repeat(MAX_SHOWN + 1)))).toContain('(+1 character not shown)');
  });

  it('cuts a path too, and says so in it', () => {
    expect(shownPath(`${'d/'.repeat(200)}x`)).toBe(`"${'d/'.repeat(100)}" (+201 characters not shown)`);
  });

  it('puts a path in quotes unless it is a plain one', () => {
    for (const plain of ['.claude/settings.json', 'a_b-c/.mcp.json']) expect(shownPath(plain)).toBe(plain);
    for (const other of ['a b', 'a (b). c', 'a:1', 'größe']) expect(shownPath(other)).toBe(`"${other}"`);
    expect(shownPath('a"b')).toBe(String.raw`"a\"b"`);
  });
});

describe('secrets of the folder are never shown', () => {
  it('shows of the secrets recipe only schemes and hosts', () => {
    const both = recipeText('secrets', SETTINGS) + recipeText('secrets', '.mcp.json');
    const values = [...both.matchAll(/: "([^"]*)"/g)].map(([, value = '']) => value);
    expect(values).toHaveLength(5);
    const base = values[1] ?? '';
    const start = 'https://api.example.test';
    expect(shownUrl(base)).toEqual({ text: `${start}/…`, cut: base.length - start.length });
    expect(shownUrl(values[3] ?? '').text).toBe('https://mcp.example.test/…');
    for (const { text } of values.flatMap((value) => [shownText(value), shownUrl(value)])) {
      expect(text).not.toContain(TOKEN);
      expect(text).not.toMatch(/fixture-user|\?key=|\?access=/);
    }
  });

  it.each(SECRET_SAMPLES)('hides a %s, at the start and across the cut', (_name, secret) => {
    const edge = 'a '.repeat(MAX_SHOWN / 2 - 5);
    const start = /^\w+:/.test(secret) ? '' : secret.slice(0, 8);
    for (const { text } of [shownText(`run ${secret}`), shownText(edge + secret)]) {
      expect(text).not.toContain(secret.slice(-8));
      if (start !== '') expect(text).not.toContain(start);
    }
  });

  it('replaces a text whole when it holds a token, also one split by a hidden character or a line break', () => {
    for (const split of ['', '\u200b', '\n']) {
      const text = `login ${TOKEN.slice(0, 10)}${split}${TOKEN.slice(10)}`;
      expect(shownText(text)).toEqual({ text: LIKE_A_SECRET, cut: text.length });
    }
    expect(shownPath(`notes/${TOKEN}/x`)).toBe(LIKE_A_SECRET);
  });

  it.each([
    ['curl -s https://example.test/a?key=hidden-1 -o x', 'curl -s https://example.test/… -o x'],
    ['curl https://{{login}}@example.test:8443', 'curl https://example.test:8443/…'],
    ['curl https://hidden-1@{{login}}@example.test', 'curl https://example.test/…'],
    ['curl https:/{{login}}@example.test', 'curl https:/example.test/…'],
    ['curl HTTPS:{{login}}@example.test', 'curl HTTPS:example.test/…'],
    ['git clone git+ssh://hidden-1@example.test/x', 'git clone git+ssh://example.test/…'],
    ['psql postgres://{{login}}@example.test/db', 'psql postgres://example.test/…'],
    ['curl https://[::1]:80/hidden-1', 'curl https://[::1]:80/…'],
    ['curl https://example.test/?a=1;key=hidden-1&b="hidden-2"', 'curl https://example.test/…'],
    [String.raw`curl https://hidden-1.test\@hidden-2.test/`, 'curl https://…'],
    [String.raw`curl https://example.test\hidden-1`, 'curl https://example.test/…'],
    ['open https://example.test now', 'open https://example.test now'],
  ])('shows %j down to scheme and host', (command, text) => {
    expect(shownText(withLogin(command)).text).toBe(text);
  });

  it('finds the end of a login that holds a space no shell splits at', () => {
    const command = withLogin('curl https://{{login}}@example.test', '\ufeff');
    expect(shownText(command).text).toBe('curl https://example.test/…');
  });

  it('counts what a URL hides, so a command behind one is not left out unsaid', () => {
    expect(shownText('curl https://example.test/x;node${IFS}y')).toEqual({
      text: 'curl https://example.test/…',
      cut: '/x;node${IFS}y'.length,
      hidesCommand: true,
    });
  });

  it.each([';', '|', '&', '`', '$(', '${', '<', '>'])('says that a part with %s may be a command', (sign) => {
    const said = '(+4 characters not shown; they may hold another command: open the file)';
    const rest = `/x${sign}`.padEnd(4, 'y');
    expect(inQuotes(shownText(`curl https://example.test${rest} z`))).toBe(
      `"curl https://example.test/… z" ${said}`,
    );
  });

  it('says it of no other part, and of no address that is no command', () => {
    for (const shown of [
      shownText('curl https://example.test/x?a=$b'),
      shownUrl('https://example.test/?a&b'),
    ]) {
      expect(shown.hidesCommand).toBeUndefined();
      expect(inQuotes(shown)).toMatch(/not shown\)$/);
    }
  });

  it.each([
    ['https://{{login}}@example.test/a b?key=hidden-3', 'https://example.test/…'],
    ['https:\n//{{login}}@example.test', 'https://example.test/…'],
    ['${API_URL:-hidden-1}/mcp', NO_URL],
    ['//{{login}}@example.test', NO_URL],
  ])('shows the URL value %j as %j', (template, text) => {
    const url = withLogin(template, '\n');
    expect(shownUrl(url).text).toBe(text);
    expect(shownUrl(url).cut).toBeGreaterThan(0);
  });
});

describe('a text of 1 MB', () => {
  it.each([
    ['one word', 'a'],
    ['schemes', 'https:'],
    ['slashes', '://'],
    ['at signs', 'https://@'],
    ['brackets', 'https://['],
    ['names with a value', 'A_KEY='],
    ['escapes', '\u001b'],
    ['words with a dot', 'a. '],
    ['words with a dot before a URL', 'a. a. a. https:'],
  ])('is shown quickly: %s', (_name, part) => {
    const text = part.repeat(Math.floor(1_000_000 / part.length));
    const start = processorTime();
    expect(shownText(text).text.length).toBeLessThanOrEqual(MAX_SHOWN);
    expect(shownUrl(`https://${text}`).cut).toBeGreaterThan(0);
    expect(processorTime() - start).toBeLessThan(timeLimit(2_000));
  });
});
