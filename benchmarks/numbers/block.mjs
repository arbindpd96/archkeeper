const NOT_YET = 'not measured yet';
const SESSION_TOKENS = 200_000;
const BEGIN = '<!-- measured:begin -->';
const END = '<!-- measured:end -->';

const number = (value) => value.toLocaleString('en-US');
const plural = (count, one, many = `${one}s`) => `${number(count)} ${count === 1 ? one : many}`;
const verb = (count, one, many) => (count === 1 ? one : many);
const sentences = (...parts) => parts.filter((part) => part !== undefined && part !== '').join(' ');

/** Looks numbers up by id. `has` says whether all of them were measured. */
function lookup({ rows }) {
  const values = new Map(rows.map((row) => [row.id, row]));
  return {
    has: (...ids) => ids.every((id) => values.has(id)),
    value: (id) => values.get(id)?.value,
    row: (id) => values.get(id),
  };
}

function accidents({ has, value }) {
  const ids = ['total', 'refused', 'asks', 'passes', 'first'].map((name) => `accidents.${name}`);
  // Left out, not shown empty, until the list is public.
  if (!has(...ids)) return undefined;
  const [total, refused, asks, , first] = ids.map(value);
  return {
    what: 'Commands behind real accidents, stopped',
    measured: `${number(refused + asks)} of ${number(total)}`,
    means: sentences(
      'Each of them cost somebody their work, and was reported in public. The list is not ours.',
      `${number(refused)} are blocked, and before ${number(asks)} you are asked.`,
      `On our first count it was ${number(first)}.`,
    ),
  };
}

function everyday({ has, value }) {
  const what = 'Everyday commands left alone';
  const ids = ['total', 'passes', 'asks', 'refused', 'deletes', 'repositories'].map(
    (name) => `everyday.${name}`,
  );
  if (!has(...ids)) return { what, measured: NOT_YET, means: '' };
  const [total, passes, asks, refused, deletes, repositories] = ids.map(value);
  return {
    what,
    measured: `${number(passes)} of ${number(total)}`,
    means: sentences(
      `The build, test and other scripts of ${plural(repositories, 'public project')}.`,
      `The safety check asks you before ${number(asks)} and blocks ${number(refused)}.`,
      deletes > 0
        ? `Of the blocked ones, ${number(deletes)} delete a folder with \`rm -rf\`; [you can allow that](docs/guards.md#options).`
        : '',
    ),
  };
}

function editedFiles(edited, changed, bytes) {
  if (edited === 0) return 'None of their own files had to be edited.';
  if (changed === 0) return `All ${number(edited)} files of theirs that it edits came back as they were.`;
  return (
    `Of the ${plural(edited, 'file')} of theirs that it edits, ` +
    `${number(changed)} came back different, by ${plural(bytes, 'byte')} in all.`
  );
}

function roundTrip({ has, value, row }) {
  const what = 'Projects the same after you remove it';
  const names = ['projects', 'same', 'filesEdited', 'filesChanged', 'bytesChanged', 'filesLeft', 'filesGone'];
  const ids = names.map((name) => `roundTrip.${name}`);
  if (!has(...ids)) return { what, measured: NOT_YET, means: '' };
  const [projects, same, edited, changed, bytes, left, gone] = ids.map(value);
  const failed = row('roundTrip.projects').of - projects;
  return {
    what,
    measured: `${number(same)} of ${number(projects)}`,
    means: sentences(
      `We added the setup to ${number(projects)} ${row('roundTrip.projects').on} and removed it again.`,
      editedFiles(edited, changed, bytes),
      left > 0 ? `${plural(left, 'file')} of ours ${verb(left, 'stays', 'stay')} behind.` : '',
      gone > 0 ? `${plural(gone, 'file')} of theirs ${verb(gone, 'is', 'are')} missing.` : '',
      'A backup stays, in a folder that git ignores.',
      failed > 0 ? `${plural(failed, 'more project')} could not be measured.` : '',
    ),
  };
}

function tokens({ has, value }) {
  const what = 'Read by Claude at every start';
  const ids = ['tokens.small', 'tokens.medium', 'tokens.full'];
  if (!has(...ids)) return { what, measured: NOT_YET, means: '' };
  const [small, medium, full] = ids.map(value);
  const share = ((medium / SESSION_TOKENS) * 100).toFixed(1);
  return {
    what,
    measured: `${number(medium)} tokens`,
    means: sentences(
      `About ${share}% of a session that holds ${number(SESSION_TOKENS)}.`,
      `That is the default setup; \`small\` takes ${number(small)} and \`full\` ${number(full)}.`,
      'An estimate: four characters are one token.',
    ),
  };
}

function wait({ has, value }, { where }) {
  const what = 'Wait before each command Claude runs';
  if (!has('guard.p50Ms', 'node.startMs')) return { what, measured: NOT_YET, means: '' };
  const whole = Math.round(value('guard.p50Ms'));
  return {
    what,
    measured: `${number(whole)} ms`,
    means: sentences(
      `A second has 1,000. ${number(Math.round(value('node.startMs')))} ms of it is Node.js starting.`,
      `Measured on ${where}.`,
    ),
  };
}

function size({ has, value }) {
  const what = 'Download';
  const ids = ['bytes', 'dependencies', 'filesWritten', 'recordsWritten'].map((name) => `package.${name}`);
  if (!has(...ids)) return { what, measured: NOT_YET, means: '' };
  const [bytes, packages, written, records] = ids.map(value);
  return {
    what,
    measured: `${number(Math.round(bytes / 1000))} kB`,
    means: sentences(
      packages === 0 ? 'No other package comes with it.' : `${plural(packages, 'other package')} with it.`,
      `The setup adds ${plural(written, 'file')} to a small project;`,
      `${number(records)} of them are its own records, for updates and removal.`,
    ),
  };
}

/** What was measured, each with its number and a sentence on what it means: first what you gain, then what it costs. */
export function measuredRows(result) {
  const numbers = lookup(result);
  return [accidents, everyday, roundTrip, tokens, wait, size].flatMap((row) => row(numbers, result) ?? []);
}

const plain = (text) => text.replaceAll(/\[([^\]]+)\]\([^)]*\)/g, '$1').replaceAll('`', '');

/** The rows as text for a terminal: each number with its name, and its sentences below it. */
export function terminalText(result) {
  return measuredRows(result)
    .map(({ what, measured, means }) => [`${measured}  ${what}`, ...(means ? [`    ${plain(means)}`] : [])])
    .map((lines) => lines.join('\n'))
    .join('\n\n');
}

const day = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** The README's block, from its begin mark to its end mark, out of a result file alone. */
export function readmeBlock(result) {
  return [
    BEGIN,
    '<!-- prettier-ignore-start -->',
    '',
    '**A script writes these numbers, and the bad ones stay in.** ' +
      `Version ${result.kit}, ${day(result.date)}. ` +
      '[How we measure](benchmarks/README.md#the-numbers-in-the-readme) · [All numbers](benchmarks/results/numbers.json)',
    '',
    '| What we measured | Result | What it means for you |',
    '| --- | ---: | --- |',
    ...measuredRows(result).map(
      ({ what, measured, means }) =>
        `| ${what} | ${measured === NOT_YET ? NOT_YET : `**${measured}**`} | ${means} |`,
    ),
    '',
    '**Does Claude work better with it?** Not measured yet. The tasks and ' +
      '[the rule that decides](benchmarks/scenarios/README.md#how-the-arms-are-compared) are public, ' +
      'and so will be the result, whatever it shows.',
    '',
    '<!-- prettier-ignore-end -->',
    END,
  ].join('\n');
}

/** Puts the block where the text has its marks; returns undefined for a text without them. */
export function withBlock(text, block) {
  const begin = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (begin === -1 && end === -1) return undefined;
  if (begin === -1 || end < begin || text.includes(BEGIN, begin + 1) || text.includes(END, end + 1)) {
    throw new Error(`the text needs ${BEGIN} once and ${END} once after it`);
  }
  return `${text.slice(0, begin)}${block}${text.slice(end + END.length)}`;
}
