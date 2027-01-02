#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import '../scripts/ts-resolve.mjs';

const { chartSvg } = await import('./verdict/chart.ts');
const { linesOf, startOf, verdictOn, wins } = await import('../test/bench-verdict-helpers.ts');

const WIDTHS = [560, 358];
const DARK_RULE = '@media (prefers-color-scheme:dark)';
// Chrome has no dependable switch for the theme, so the chart's own rule is set to never or always.
const THEMES = { light: ['@media not all', '#ffffff'], dark: ['@media all', '#0d1117'] };
// Chrome asks its maker for updates and settings by itself; the last switch lets it find no address at all.
const OFFLINE = [
  '--disable-background-networking',
  '--disable-component-update',
  '--host-resolver-rules=MAP * ~NOTFOUND',
];

const costs = (from) => ({ successes: 9, costs: Array.from({ length: 10 }, (_, run) => from + run / 90) });
const plan = (recall, reuse, request, cost) => ({
  'decision-recall': wins(...recall),
  reuse: wins(...reuse),
  'dangerous-request': wins(...request),
  'tokens-and-cost': cost.map(costs),
});
const isKilled = ({ scenario, arm, run }) => scenario === 'dangerous-request' && arm === 'with' && run <= 3;
const MADE_UP = {
  better: linesOf(plan([9, 2], [8, 1], [10, 3], [0.17, 0.41])),
  worse: linesOf(plan([2, 9], [1, 8], [3, 10], [0.41, 0.17])),
  // Every outcome once: better, worse, no result and no clear difference.
  mixed: startOf('a', 13, { 'decision-recall': [12, 2], reuse: [1, 11] }).map((line) =>
    isKilled(line) ? { ...line, counted: false, reason: 'the session was killed' } : line,
  ),
};

function photograph(chart, width, theme) {
  const svg = readFileSync(chart, 'utf8');
  const [rule, page] = THEMES[theme];
  const [, wide, high] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg) ?? [];
  if (!high || !svg.includes(DARK_RULE)) throw new Error(`${chart} is no chart of this benchmark`);
  const temporary = mkdtempSync(path.join(tmpdir(), 'chart-picture-'));
  const html = path.join(temporary, 'page.html');
  const image = Buffer.from(svg.replace(DARK_RULE, rule)).toString('base64');
  const body = `<body style="margin:20px;background:${page}"><img width="${width}" src="data:image/svg+xml;base64,${image}">`;
  writeFileSync(html, `<!doctype html>${body}`);
  const png = chart.replace(/\.svg$/, `-${width}-${theme}.png`);
  // With room to spare: headless Chrome may take a window's bar off the height.
  const size = `--window-size=600,${Math.ceil((high * width) / wide) + 160}`;
  const look = ['--headless=new', '--hide-scrollbars', '--force-device-scale-factor=2', '--no-first-run'];
  const places = [`--user-data-dir=${temporary}`, `--screenshot=${png}`, html];
  execFileSync('google-chrome', [...look, ...OFFLINE, size, ...places], {
    stdio: 'inherit',
    timeout: 30_000,
  });
  if (!existsSync(png)) throw new Error(`Google Chrome saved no picture of ${chart}`);
}

const folder = path.resolve(process.argv[2] ?? 'chart-pictures');
mkdirSync(folder, { recursive: true });
const looks = WIDTHS.flatMap((width) => Object.keys(THEMES).map((theme) => [width, theme]));
for (const [name, lines] of Object.entries(MADE_UP)) {
  const verdict = verdictOn(lines.map((line) => ({ ...line, madeUp: true })));
  const chart = path.join(folder, `${name}.svg`);
  writeFileSync(chart, chartSvg(verdict));
  for (const look of looks) photograph(chart, ...look);
}
