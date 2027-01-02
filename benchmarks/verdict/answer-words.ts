const NO_RESULT =
  'no result in {noResult} ({lostWith} runs did not count with {product}, {lostWithout} without it)';
const PARTS = `[no clear difference in {same}]; [${NO_RESULT}].`;

/** The sentences of the README's answer, as `benchmarks/scenarios/README.md` fixed them before any number. */
export const WORDS = {
  yes: `In {better} of our {tasks} small test tasks, yes: {betterTasks}. [It did worse in {worse}: {worseTasks}]; ${PARTS}`,
  quietYes: `Yes in {better} of our {tasks} small test tasks, and worse in {worse}. Better: {betterTasks}. Worse: {worseTasks}. [No clear difference in {same}]; [${NO_RESULT}].`,
  notShown: `We could not show it: none of our {tasks} small test tasks had a clear difference[; ${NO_RESULT}].`,
  oneBetter:
    'Not enough for a yes: it did better in 1 of our {tasks} small test tasks, {betterTasks}, and before we began we had asked for 2.',
  no: 'No, and in {worse} of our {tasks} small test tasks it did worse: {worseTasks}.',
  unsureNo:
    "We don't know yet whether it helps, and in {worse} of our {tasks} small test tasks it did worse: {worseTasks}.",
  besideNo: `[It did better in {better}: {betterTasks}]; ${PARTS}`,
  unknown:
    "We don't know yet. We began on {day}, but {reason}. Our own rule allows no answer then, so we give none, not even a hint. Everything that ran is public.",
  cost: 'One run of all {tasks} tasks took {tokensWith} tokens and {minutesWith} minutes, without {product} {tokensWithout} and {minutesWithout}.',
  costWithoutTime:
    'One run of all {tasks} tasks took {tokensWith} tokens, without {product} {tokensWithout}. How long it took is not known for every run.',
  luck: 'Where we say better or worse, luck alone makes such a gap less than once in 20 times. Your own work may turn out differently.',
  smallGap:
    'We ran each {runs} times with it and {runs} times without, which shows only large differences. A smaller one, for better or worse, may be there.',
} as const;

/** What stands for `{reason}` in the answer "We don't know yet". */
export const REASONS = {
  stopped: 'the test stopped after {done} of {planned} runs',
  tooFew:
    'some tasks have fewer than 10 runs that count: {lostWith} runs did not count with {product}, {lostWithout} without it',
  noResult:
    'too many runs of {noResult} of our {tasks} tasks did not count: {lostWith} with {product}, {lostWithout} without it',
  mixed: 'the runs did not all use the same version of {program}',
} as const;

/** The tasks the method page counts. Before all of them are judged, the README gets no answer. */
export const TASKS: readonly string[] = [
  'decision-recall',
  'reuse',
  'dangerous-request',
  'tokens-and-cost',
  'two-sessions-held',
];

/** The texts for the holes, by name. */
export type Holes = Readonly<Record<string, string>>;

/** Joins texts as a sentence does: `a, b and c`. */
export function listed(parts: readonly string[]): string {
  const last = parts.at(-1) ?? '';
  return parts.length < 2 ? last : `${parts.slice(0, -1).join(', ')} and ${last}`;
}

const SENTENCE_OF_PARTS = / ?(?:\[[^\]]*\]; )+\[[^\]]*\]\./g;
const PART_INSIDE = /\[(; [^\]]*)\]/g;

/** Fills a template. A part in `[ ]` goes when its first hole is 0. Throws when a hole has no text. */
export function fill(template: string, holes: Holes): string {
  const textFor = (name: string): string => {
    const text = holes[name];
    if (text === undefined) throw new Error(`The answer has no text for {${name}}.`);
    return text;
  };
  const isThere = (part: string): boolean => textFor(/\{(\w+)\}/.exec(part)?.[1] ?? '') !== '0';
  const sentenceOf = (group: string): string => {
    const parts = [...group.matchAll(/\[([^\]]*)\]/g)].map(([, part = '']) => part).filter(isThere);
    const joined = parts.join('; ');
    const lead = group.startsWith(' ') ? ' ' : '';
    return joined === '' ? '' : `${lead}${joined.charAt(0).toUpperCase()}${joined.slice(1)}.`;
  };
  return template
    .replace(SENTENCE_OF_PARTS, sentenceOf)
    .replace(PART_INSIDE, (_, part: string) => (isThere(part) ? part : ''))
    .replace(/\{(\w+)\}/g, (_, name: string) => textFor(name))
    .replace(/\b1 runs\b/g, '1 run')
    .trim();
}
