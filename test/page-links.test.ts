import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Lexer, type Token } from 'marked';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { REPO_ROOT } from './helpers.js';

const OWN_PAGES = `https://github.com/arbindpd96/${BRAND.npmName}/blob/main/`;
const HTML_TARGET = /\b(?:href|src|srcset)="([^"\s]+)"/g;
const HTML_ANCHOR = /\b(?:id|name)="([^"]+)"/g;

/** What a page links to, and the anchors it has. */
interface Page {
  readonly targets: readonly string[];
  readonly anchors: ReadonlySet<string>;
}

function allTokens(tokens: readonly Token[]): Token[] {
  const all: Token[] = [];
  const visit = (token: Token): void => {
    all.push(token);
    const { tokens: inner = [], items = [], header, rows = [] } = token as unknown as Nested;
    // The header of a table is its first row. That of a cell only tells whether the cell stands there.
    const first = Array.isArray(header) ? (header as readonly Token[]) : [];
    for (const each of [...inner, ...items, ...first, ...rows.flat()]) visit(each);
  };
  tokens.forEach(visit);
  return all;
}

interface Nested {
  readonly tokens?: readonly Token[];
  readonly items?: readonly Token[];
  readonly header?: unknown;
  readonly rows?: readonly (readonly Token[])[];
}

/** The words of a heading as a reader sees them, without the signs of Markdown. */
function shownText(token: Token): string {
  const { tokens = [] } = token as unknown as Nested;
  if (tokens.length > 0) return tokens.map(shownText).join('');
  return token.type === 'html' || !('text' in token) ? '' : String(token.text);
}

/** The anchor GitHub gives a heading: in lower case, with a hyphen for each space and without other signs. */
const slugOf = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replaceAll(' ', '-');

// The second heading with the same words gets `-1`, the third `-2`.
function headingAnchors(tokens: readonly Token[]): string[] {
  const seen = new Map<string, number>();
  return tokens
    .filter(({ type }) => type === 'heading')
    .map((heading) => {
      const slug = slugOf(shownText(heading));
      const before = seen.get(slug) ?? 0;
      seen.set(slug, before + 1);
      return before === 0 ? slug : `${slug}-${String(before)}`;
    });
}

/** Reads a page as Markdown, so that a link inside a code block is none. */
function pageOf(text: string): Page {
  const tokens = allTokens(new Lexer().lex(text));
  const html = tokens.flatMap((token) => (token.type === 'html' ? [token.raw] : [])).join('\n');
  const links = tokens.flatMap((token) =>
    token.type === 'link' || token.type === 'image' ? [String((token as { href?: unknown }).href)] : [],
  );
  const found = (pattern: RegExp): string[] => [...html.matchAll(pattern)].map(([, value = '']) => value);
  return {
    targets: [...links, ...found(HTML_TARGET)],
    anchors: new Set([...headingAnchors(tokens), ...found(HTML_ANCHOR)]),
  };
}

/** The links of a page that lead nowhere. `read` gives the text of a file, or undefined where there is none. */
function deadLinks(
  file: string,
  { files, read }: { files: ReadonlySet<string>; read: (file: string) => string },
): string[] {
  return pageOf(read(file)).targets.filter((target) => {
    const own = target.startsWith(OWN_PAGES) ? `/${target.slice(OWN_PAGES.length)}` : target;
    if (/^[a-z][a-z\d+.-]*:/i.test(own)) return false;
    const [address = '', anchor] = own.split('#');
    const from = address.startsWith('/') ? '.' : path.posix.dirname(file);
    const to =
      address === ''
        ? file
        : path.posix.join(from, decodeURIComponent(address).replace(/^\//, '')).replace(/\/$/, '');
    if (!files.has(to)) return true;
    return anchor !== undefined && to.endsWith('.md') && !pageOf(read(to)).anchors.has(anchor);
  });
}

// Git's own list has the names as they are written, while a Mac opens `Guards.md` for `guards.md` too.
const LISTED = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: REPO_ROOT,
  encoding: 'utf8',
})
  .split('\n')
  .filter((file) => file !== '');
const folders = (file: string): string[] =>
  file.split('/').map((_, at, parts) => parts.slice(0, at + 1).join('/'));
const FILES = new Set(['.', ...LISTED.flatMap(folders)]);
const PAGES = LISTED.filter(
  (file) => /^(?:README|CONTRIBUTING|SECURITY)\.md$/.test(file) || /^docs\/.*\.md$/.test(file),
);
const read = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');

describe('the links of the pages in the root and in docs/', () => {
  it.each(PAGES)('of %s lead to a file and a heading that are there', (page) => {
    expect(deadLinks(page, { files: FILES, read })).toEqual([]);
  });
});

describe('the check of links', () => {
  const made = new Map([
    ['README.md', '# Top\n\n## A `b` & c!\n\n## Same\n\n## Same\n\n<a id="own"></a>\n'],
    ['docs/a.md', '# A\n'],
  ]);
  const files = new Set(['README.md', 'docs', 'docs/a.md', 'docs/new.md']);
  const dead = (text: string): string[] =>
    deadLinks('docs/new.md', { files, read: (file) => made.get(file) ?? text });

  it.each([
    '[a](a.md)',
    '[a](../README.md#a-b--c)',
    '[a](../README.md#same-1)',
    '[a](../README.md#own)',
    '[a](../docs/)',
    '[a][b]\n\n[b]: a.md#a',
    '## Here\n\n[a](#here)',
    '`[a](gone.md)`',
    '```md\n[a](gone.md)\n```',
    '[a](https://example.com/gone#x)',
    `[a](${OWN_PAGES}docs/a.md#a)`,
  ])('finds nothing wrong with %s', (text) => {
    expect(dead(text)).toEqual([]);
  });

  it.each([
    ['[a](gone.md)', 'gone.md'],
    ['[a](A.md)', 'A.md'],
    ['[a](a.md#gone)', 'a.md#gone'],
    ['[a](#gone)', '#gone'],
    ['[a](../README.md#same-2)', '../README.md#same-2'],
    ['![a](gone.gif)', 'gone.gif'],
    ['| a |\n| - |\n| [a](gone.md) |', 'gone.md'],
    ['- [a](gone.md)', 'gone.md'],
    ['<p><img src="gone.gif"></p>', 'gone.gif'],
    [`[a](${OWN_PAGES}docs/gone.md)`, `${OWN_PAGES}docs/gone.md`],
  ])('names the dead link of %s', (text, target) => {
    expect(dead(text)).toEqual([target]);
  });
});
