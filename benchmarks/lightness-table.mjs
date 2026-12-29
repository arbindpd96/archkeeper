import { CHARS_PER_TOKEN } from '../scripts/context-rules.mjs';

const NOTE =
  `Tokens are an estimate, not a measurement: characters divided by ${CHARS_PER_TOKEN}, on the example project ` +
  'where the preset is largest, with the session-start text counted at its cap rather than at what it prints. ' +
  'Your own CLAUDE.md and rules come on top.';

const cellsOf = (line) =>
  line
    .slice(1, -1)
    .split('|')
    .map((cell) => cell.trim());

/** Reads the first Markdown table in a script's output as one object per row, keyed by column title. */
export function tableRows(output) {
  const lines = output.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('|'));
  if (start === -1) throw new Error('the output holds no table');
  const length = lines.slice(start).findIndex((line) => !line.startsWith('|'));
  const [titles, , ...rows] = lines
    .slice(start, length === -1 ? undefined : start + length)
    .map((line) => cellsOf(line));
  return rows.map((cells) => Object.fromEntries(titles.map((title, index) => [title, cells[index]])));
}

/** Returns a row's cell, or throws naming the column that the script no longer prints. */
function cell(row, title) {
  const value = row[title];
  if (value === undefined || value === '') throw new Error(`a row has no "${title}": ${JSON.stringify(row)}`);
  return value;
}

function packageRow(rows, item, label) {
  const row = rows.find((candidate) => candidate.Item === item);
  if (row === undefined) throw new Error(`the package table has no "${item}" row`);
  return [label, cell(row, 'Size'), cell(row, 'Budget')];
}

/** Renders the README's Lightness table and its note from what `npm run context` and `npm run package` print. */
export function lightnessTable(contextOutput, packageOutput) {
  const sizes = tableRows(packageOutput);
  const presets = tableRows(contextOutput).map((row) => [
    `Always-on context, ${cell(row, 'Preset')} preset`,
    `about ${cell(row, 'Always-on tokens')} tokens`,
    `${cell(row, 'Budget')} tokens`,
  ]);
  if (presets.length === 0) throw new Error('the context table has no preset');
  const rows = [
    packageRow(sizes, 'Tarball', 'npm package, compressed'),
    packageRow(sizes, 'Runtime dependencies', 'Runtime dependencies'),
    ...presets,
  ];
  return [
    '| What | Size | Budget |',
    '| --- | --- | --- |',
    ...rows.map((row) => `| ${row.join(' | ')} |`),
    '',
    NOTE,
  ].join('\n');
}
