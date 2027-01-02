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
  const ids = ['total', 'refused', 'asks', 'passes', 'first', 'unseen'].map((name) => `accidents.${name}`);
  // Left out, not shown empty, until the list is public.
  if (!has(...ids)) return undefined;
  const [total, refused, asks, passes, first, unseen] = ids.map(value);
  return {
    what: 'Commands from public reports of accidents, stopped',
    measured: `${number(refused + asks)} of ${number(total)}`,
    means: sentences(
      `${number(refused)} are blocked, before ${number(asks)} you are asked, and ${number(passes)} pass.`,
      `We chose which to count, and changed the guard after a first count of ${number(first)} stopped, so this is no blind test.`,
      `In at least ${number(unseen)} the damage happened where the guard cannot look.`,
      '[Where they come from](benchmarks/accidents/README.md).',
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
      `Build, test and other scripts of ${plural(repositories, 'public project')}.`,
      `You are asked before ${number(asks)}, and ${number(refused)} are blocked:`,
      `${number(deletes)} of those delete a folder with \`rm -rf\`, which [you can allow](docs/guards.md#options).`,
    ),
  };
}

const ofAll = ({ version, passes }, commands) => `${version}: ${number(passes)} of ${number(commands)}`;

/** Commands of real sessions, for two versions side by side. Left out where nobody drew them. */
function typedCommands(result) {
  if (result === undefined) return undefined;
  const { kits, list } = result;
  const counted = kits.every(({ passes }) => passes !== null);
  const { version, asks, refused, fixedRule } = kits.at(-1);
  const byWord = fixedRule > 0 ? `, ${number(fixedRule)} of them only for words such as \`rm -rf\`` : '';
  return {
    what: 'Commands Claude Code typed, left alone',
    measured: counted ? kits.map((kit) => ofAll(kit, list.commands)).join(' · ') : NOT_YET,
    means: sentences(
      `From its sessions in ${number(list.projects)} public projects, most of them of one company, mostly in Go.`,
      counted
        ? `In ${version} you are asked before ${number(asks)}, and ${number(refused)} are blocked${byWord}.`
        : '',
      '[How they were drawn](benchmarks/agent-commands/README.md).',
    ),
  };
}

function editedFiles(edited, changed, bytes) {
  if (edited === 0) return 'It edited none of their own files.';
  const back = `It edited ${plural(edited, 'file')} of theirs`;
  if (changed === 0) return `${back}, and all came back as they were.`;
  return `${back}; ${number(changed)} came back different, by ${plural(bytes, 'byte')} in all.`;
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
      `Set up in ${number(projects)} ${row('roundTrip.projects').on}, then removed.`,
      editedFiles(edited, changed, bytes),
      gone > 0 ? `${plural(gone, 'file')} of theirs ${verb(gone, 'is', 'are')} missing.` : '',
      left > 0
        ? `${plural(left, 'file')} of ours ${verb(left, 'stays', 'stay')} behind, besides a backup.`
        : 'Only a backup stays, in a folder that git ignores.',
      failed > 0 ? `${plural(failed, 'more project')} could not be measured.` : '',
    ),
  };
}

const SIZES = ['small', 'medium', 'full'];
const COUNTED = ['new', 'largest'].flatMap((kind) => SIZES.map((size) => `context.${kind}.${size}`));
const shareOf = (tokens) =>
  `${((tokens / SESSION_TOKENS) * 100).toFixed(1)}% of a session that holds ${number(SESSION_TOKENS)}.`;
const hundreds = (tokens) => number(Math.round(tokens / 100) * 100);

/** The row by Claude Code's own count, rounded, since other notes give another number. */
function countedTokens(what, { value }) {
  const counts = COUNTED.map(value);
  const [small, medium, full] = counts;
  const added = SIZES.map((_, at) => counts[at + SIZES.length] - counts[at]);
  return {
    what,
    measured: `about ${hundreds(medium)} tokens`,
    means: sentences(
      `In a new project, about ${shareOf(medium)}`,
      `The smallest setup takes about ${hundreds(small)}, the largest about ${hundreds(full)}.`,
      `Long notes can add about ${hundreds(Math.min(...added))} to ${hundreds(Math.max(...added))}.`,
      `The plugin's agents add ${number(value('context.plugin'))}. Counted by Claude Code (\`/context\`).`,
    ),
  };
}

function tokens(numbers) {
  const { has, value } = numbers;
  const what = 'Read by Claude at every start';
  if (has(...COUNTED, 'context.plugin')) return countedTokens(what, numbers);
  // A result from before 0.5.0 holds only our estimate.
  const ids = SIZES.map((size) => `tokens.${size}`);
  if (!has(...ids)) return { what, measured: NOT_YET, means: '' };
  const [small, medium, full] = ids.map(value);
  return {
    what,
    measured: `${number(medium)} tokens`,
    means: sentences(
      `About ${shareOf(medium)}`,
      `The smallest setup takes ${number(small)}, the largest ${number(full)}.`,
      'Estimated: four characters are one token.',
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
      `A second has 1,000. Node.js alone needs ${number(Math.round(value('node.startMs')))} of them to start.`,
      `Timed on ${where}.`,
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
      `It adds ${plural(written, 'file')} to a small project;`,
      `${number(records)} are its own records, for updates and removal.`,
    ),
  };
}

/**
 * What was measured, each with its number and a sentence on what it means: first what you gain, then what it costs.
 * `typed` is the result of `benchmarks/agent-commands/`, and without it that row is left out.
 */
export function measuredRows(result, typed) {
  const numbers = lookup(result);
  const rows = [accidents, everyday, () => typedCommands(typed), roundTrip, tokens, wait, size];
  return rows.flatMap((row) => row(numbers, result) ?? []);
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

/** The README's block, from its begin mark to its end mark, out of the result files alone. */
export function readmeBlock(result, typed) {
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
    ...measuredRows(result, typed).map(
      ({ what, measured, means }) =>
        `| ${what} | ${measured === NOT_YET ? NOT_YET : `**${measured}**`} | ${means} |`,
    ),
    '',
    '**Does Claude work better with it?** [Not measured yet](benchmarks/scenarios/README.md#the-scenarios). ' +
      '[The rule that decides](benchmarks/scenarios/README.md#how-the-arms-are-compared) is public, and we will ' +
      'publish the result, whatever it shows.',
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
