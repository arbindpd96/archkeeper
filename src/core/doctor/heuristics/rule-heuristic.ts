import type { CheckContext, Draft } from '../check-context.js';
import type { MemoryText } from './paragraphs.js';

/** Something a memory file may forbid, and the deny rule that enforces it. */
interface Forbidden {
  readonly name: string;
  readonly pattern: RegExp;
  readonly deny: string;
}

const FORBIDS = /\b(?:never|do not|don['’]t|must not|mustn['’]t)\b/i;
/** What comes before a "never" that is a condition or a reason, as in "if you don't", and no rule. */
const CONDITION = /\b(?:if|when|since|because|why|whether)\b[^,.;:]*$/i;
/** Where an order starts, as "we do not" and "the tests don't" only tell what is so. */
const ORDER = /(?:^|[.,:;!?(–—-]|\b(?:and|please|so|but|then|or|also))\W*$/i;
/** A rule with an exception is a matter of judgement, which no deny rule can take. */
const EXCEPTION = /\b(?:unless|without|except|until|before|if|when|while|only|outside|directly)\b/i;
/**
 * The words that may stand between a "never" and what it forbids. Any other word, as in "don't forget to" or "never
 * open a pull request", makes the line about something else.
 */
const BETWEEN = `(?:(?:${[
  'ever|use|run|do|execute|call|pass|try|a|an|any|the|your|our|all|or|and|with|using|by|via|like|such|as|of|from|in',
  'read|open|cat|print|show|access|edit|write|change|modify|log|echo|contents?|values?|files?|secrets?|variables',
  'git|commit|push|force|skip|bypass|pre|hooks?|checks?|commands?|sudo|rm|rf|no|verify|env',
].join('|')})[^\\w:]+){0,14}`;
/** Words after `.env` that make the line about the code of the app, such as "in components". */
const IN_THE_APP = '[`"\'* ]{0,4}(?:files? )?(?:in|from|at|inside|by|with|as|via)\\b';
const FORBIDDEN: readonly Forbidden[] = [
  {
    name: 'reading .env files',
    pattern: forbidding(
      `(?:read|open|cat|print|show|access)[^\\w:]+${BETWEEN}\\.env(?![\\w/-]|\\.\\w|${IN_THE_APP})`,
    ),
    deny: 'Read(**/.env)',
  },
  {
    name: 'a force push',
    pattern: forbidding('(?:force[- ]push|push\\b[^,:]{0,20}[ `](?:--force|-f)(?![\\w-]))'),
    deny: 'Bash(git push --force:*)',
  },
  { name: 'rm -rf', pattern: forbidding('rm -(?:rf|fr)\\b'), deny: 'Bash(rm -rf:*)' },
  {
    name: '--no-verify',
    pattern: forbidding('--no-verify\\b'),
    deny: 'Bash(git commit --no-verify:*)',
  },
];
const REACH = 160;
const REACH_BACK = 60;

function forbidding(what: string): RegExp {
  return new RegExp(`^[^\\w:]+${BETWEEN}${what}`, 'i');
}

function forbiddenIn(text: string): { readonly found: readonly Forbidden[]; readonly at: number } {
  const match = FORBIDS.exec(text);
  const none = { found: [], at: 0 };
  if (match === null) return none;
  const { 0: word, index: at } = match;
  const before = text.slice(Math.max(0, at - REACH_BACK), at);
  if (CONDITION.test(before) || (/^do/i.test(word) && !ORDER.test(before))) return none;
  const from = at + word.length;
  const [rule = ''] = text.slice(from, from + REACH).split(/[.!?;]\s/, 1);
  if (EXCEPTION.test(rule)) return none;
  return { found: FORBIDDEN.filter(({ pattern }) => pattern.test(rule)), at };
}

function mayEnforce({ graph }: CheckContext): boolean {
  return graph.settings.some(
    ({ readable, lineOf }) =>
      !readable ||
      [['permissions', 'deny'], ['hooks', 'PreToolUse'], ['sandbox']].some(
        (key) => lineOf(...key) !== undefined,
      ),
  );
}

/** MEM-36: a rule without exceptions that no setting of the project enforces, once for all the files. */
export function ruleHeuristic(context: CheckContext, texts: readonly MemoryText[]): Draft[] {
  if (mayEnforce(context)) return [];
  const rules = texts.flatMap(({ file, paragraphs }) =>
    paragraphs.flatMap(({ text, lineAt }) => {
      const { found, at } = forbiddenIn(text);
      return found.map((what) => ({ file, line: lineAt(at), what }));
    }),
  );
  const [first] = rules;
  if (first === undefined) return [];
  const all = [...new Set(rules.map(({ what }) => what))];
  const deny = all.map((what) => `"${what.deny}"`).join(', ');
  return [
    {
      id: 'MEM-36',
      severity: 'info',
      file: first.file,
      line: first.line,
      problem: `the memory files forbid ${all.map(({ name }) => name).join(', ')}, and nothing in this project's settings enforces it.`,
      why: 'Claude Code treats memory files as context, so Claude can still do it.',
      fix: `if there are no exceptions, add ${deny} to permissions.deny in .claude/settings.json.`,
    },
  ];
}
