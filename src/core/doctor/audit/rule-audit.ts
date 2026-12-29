import { splitFrontmatter } from '../../memory-imports.js';
import { linesAt } from '../../token-places.js';
import { type CheckContext, type Draft, filesWithin, surelyLoads } from '../check-context.js';
import { MAX_HOPS } from '../load-graph.js';

type Told = Pick<Draft, 'severity' | 'problem' | 'why' | 'fix'> & { readonly line: number };

const EVERY_SESSION = 'the rule then loads in every session, not only for the files it is about.';
const PATHS_FIX = 'write paths: with each glob in quotes, as in paths: "src/**/*.ts".';
const SCOPE_KEY = /^(?:paths|globs|applyTo)[ \t]*:/;
const PATHS_KEY = /^(?:paths|"paths"|'paths')[ \t]*:/m;
const NEXT_KEY = /\n(?=[^\s#-])/;
// The keys of Cursor and Copilot, and the singular, each with a value that is not every file.
const OTHER_KEY = /^(globs|applyTo|path)[ \t]*:[ \t]*(?!["']?\*\*(?:\/\*)?["']?[ \t]*$)[^\s#]/m;
const ALWAYS = /^alwaysApply[ \t]*:[ \t]*true\b/m;
// An unquoted glob that starts with `*` is a YAML alias, and one with no anchor makes the whole text invalid. No two
// runs of spaces may meet here, or a long one takes the square of its length.
const BARE_ALIAS = /^(?:[^\s:]+[ \t]*:[ \t]*(?:\[[ \t]*)?|[ \t]*-[ \t]*)\*/m;
const TAB_INDENT = /^ *\t[ \t]*\S/m;
/** How many lines from the top frontmatter is looked for, and how many lines of it. */
const NEAR = 20;
const NEVER_READ = /\.(?:mdc|mdx|markdown|txt)$/i;

function misplaced(lfText: string): Told | undefined {
  const lines = lfText.split('\n', NEAR * 2);
  const start = lines.findIndex((line) => line.trimEnd() === '---');
  if (start === -1 || start > NEAR || lines.slice(0, start).some((line) => /^\s*(?:```|~~~)/.test(line))) {
    return undefined;
  }
  const rest = lines.slice(start + 1, start + 1 + NEAR);
  const end = rest.findIndex((line) => line.trimEnd() === '---');
  if (!rest.slice(0, end === -1 ? undefined : end).some((line) => SCOPE_KEY.test(line))) return undefined;
  const isLate = start > 0;
  return {
    severity: 'warn',
    line: start + 1,
    problem: isLate
      ? 'this frontmatter does not start on the first line, so Claude Code reads it as plain text.'
      : 'this frontmatter has no closing ---, so Claude Code reads it as plain text.',
    why: EVERY_SESSION,
    fix: isLate ? 'move the frontmatter to the very top of the file.' : 'add a --- line after its last key.',
  };
}

function invalidYaml(yaml: string): readonly [index: number, problem: string] | undefined {
  const from = PATHS_KEY.exec(yaml)?.index;
  if (from === undefined) return undefined;
  const [value = ''] = yaml.slice(from).split(NEXT_KEY, 1);
  const alias = yaml.includes('&') ? null : BARE_ALIAS.exec(value);
  if (alias !== null) {
    return [from + alias.index, 'a glob here starts with * and has no quotes, which is invalid YAML.'];
  }
  const tab = TAB_INDENT.exec(value);
  if (tab === null) return undefined;
  return [from + tab.index, 'this line is indented with a tab, which is invalid YAML.'];
}

function ignoredKey(yaml: string): readonly [index: number, problem: string] | undefined {
  const key = PATHS_KEY.test(yaml) || ALWAYS.test(yaml) ? null : OTHER_KEY.exec(yaml);
  if (key === null) return undefined;
  return [key.index, `Claude Code does not read ${key[1] ?? ''}: in a rule, only paths:.`];
}

function frontmatterFinding(lfText: string): Told | undefined {
  const { frontmatter } = splitFrontmatter(lfText);
  if (frontmatter === undefined) return misplaced(lfText);
  const invalid = invalidYaml(frontmatter);
  const [index, problem] = invalid ?? ignoredKey(frontmatter) ?? [];
  if (index === undefined || problem === undefined) return undefined;
  const [line = 1] = linesAt(lfText, [lfText.indexOf(frontmatter) + index]);
  const why = invalid === undefined ? EVERY_SESSION : `Claude Code may drop all of it, and ${EVERY_SESSION}`;
  return { severity: 'warn', line, problem, why, fix: PATHS_FIX };
}

function unreadRule(file: string): Draft[] {
  const isUpper = file.toLowerCase().endsWith('.md');
  if (!isUpper && !NEVER_READ.test(file)) return [];
  return [
    {
      id: 'MEM-23',
      severity: isUpper ? 'info' : 'warn',
      file,
      line: null,
      problem: `Claude Code ${isUpper ? 'may not load' : 'does not load'} this file as a rule: it looks for names that end in .md.`,
      why: 'whoever wrote it may take it for a rule that Claude follows.',
      fix: 'give it a name that ends in .md, or move it out of .claude/rules/ if it is no rule.',
    },
  ];
}

function idlePaths(context: CheckContext, file: string): Draft[] {
  const { lfText } = context.graph.file(file);
  const { frontmatter } = splitFrontmatter(lfText);
  const key = PATHS_KEY.exec(frontmatter ?? '');
  if (key === null || !surelyLoads(context, file)) return [];
  const [line = 1] = linesAt(lfText, [lfText.indexOf(frontmatter ?? '') + key.index]);
  return [
    {
      id: 'MEM-24',
      severity: 'info',
      file,
      line,
      problem: 'paths: limits nothing here, so this file loads in every session.',
      why: 'Claude Code reads paths: only in the files of .claude/rules/.',
      fix: 'move the text to a file in .claude/rules/ to limit it to some files, or delete the key.',
    },
  ];
}

/** MEM-22, rule frontmatter that Claude Code ignores, MEM-23, a rule it never loads, and MEM-24, an idle `paths:`. */
export function ruleAudit(context: CheckContext): Draft[] {
  const { graph } = context;
  const { paths, others } = graph.roots.rules;
  const rules = new Set(paths);
  const frontmatter = paths.flatMap((file): Draft[] => {
    const told = frontmatterFinding(graph.file(file).lfText);
    return told === undefined ? [] : [{ id: 'MEM-22', file, ...told }];
  });
  const idle = filesWithin(context, MAX_HOPS).filter(({ path }) => !rules.has(path));
  return [
    ...frontmatter,
    ...others.flatMap(unreadRule),
    ...idle.flatMap(({ path }) => idlePaths(context, path)),
  ];
}
