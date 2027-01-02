import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { NEWEST_LINE, npxLine, WORDS } from '../core/command-words.js';
import { NO_LANGUAGE } from '../core/stack-profile.js';
import type { Session } from './context.js';
import type { GitState } from './git-state.js';
import { BUILT, gate, UNBUILT } from './look/banner.js';
import { badge, type Row, rows } from './look/blocks.js';
import { fold, page, shortened, toned } from './look/lines.js';
import { type Theme, themeFor } from './look/theme.js';
import { PART_LINES } from './part-lines.js';
import { isFolder } from './project-root.js';
import type { Choice } from './prompts.js';
import { shortFolder } from './screen.js';
import { type KnownProject, type NewProject, type StartFacts, startFacts } from './start-facts.js';

type Answer = 'setup' | 'look' | 'scan' | 'update' | 'check' | 'parts' | 'remove';

const LONGEST_VALUE = 20;
const STOPPED = 1;
const BASE = 'base';

const GIT_WORDS: Readonly<Record<GitState, string>> = {
  clean: 'clean',
  dirty: 'changes that are not committed yet',
  'not-a-repo': 'not used here yet',
  ignored: 'this folder is ignored by git',
  unknown: 'could not be checked',
  filters: 'could not be checked',
};

const SCAN: Choice<Answer> = { value: 'scan', label: 'Scan a project you downloaded' };

/**
 * The first screen: shows what is here and asks what to do. Returns the command line to run next, or an exit code when
 * there is none.
 */
export async function startScreen(session: Session): Promise<readonly string[] | number> {
  const { context, info } = session;
  const theme = themeFor(context.terminal);
  const facts = startFacts(session);
  context.output.stdout(startPage(theme, facts, info.version, context.brand));
  if (facts.kind === 'newer') return STOPPED;
  const answers = answersTo(facts, info.version);
  const answer = await context.prompter.select(
    'What would you like to do?',
    answers,
    answers[0]?.value ?? 'scan',
  );
  const line = answer === undefined ? undefined : await commandLine(session, theme, facts, answer);
  if (line !== undefined) return line;
  context.output.stdout(page(fold(theme, badge(theme, 'note', 'Stopped. Nothing was written.'))));
  return STOPPED;
}

/** What stands on the first screen above its question; `running` is the version that prints it. */
export function startPage(theme: Theme, facts: StartFacts, running: string, brand: Brand): string {
  const folder = 'folder' in facts ? shortFolder(theme, facts.folder) : undefined;
  const title = folder === undefined ? 'Notes, rules and safety for Claude Code.' : `${folder} is set up`;
  const inside = (room: Theme): string[] => rows(room, rowsOf(room, facts, running));
  return page(
    gate(theme, { title, inside }, folder === undefined ? UNBUILT : BUILT, brand),
    linesBelow(theme, facts),
  );
}

function linesBelow(theme: Theme, facts: StartFacts): string[] {
  if (facts.kind === 'shared') {
    return [
      ...fold(theme, `This ${facts.problem}.`),
      ...fold(theme, ['To set up a project, type ', toned('command', npxLine()), ' in its folder.']),
    ];
  }
  if (facts.kind !== 'newer') return [];
  const version = shortened(theme, facts.version, LONGEST_VALUE);
  return [
    ...fold(theme, `This project was set up with the newer ${version}. Run:`),
    ...fold(theme, toned('command', NEWEST_LINE)),
  ];
}

function rowsOf(theme: Theme, facts: StartFacts, running: string): Row[] {
  if (facts.kind === 'new') return newRows(theme, facts);
  return facts.kind === 'known' ? knownRows(theme, facts, running) : [];
}

function newRows(theme: Theme, { stack, tools, git }: NewProject): Row[] {
  const list = (names: readonly string[]): string => names.join(` ${theme.signs.note} `);
  return [
    { label: 'Found', text: list(stack) || NO_LANGUAGE },
    ...(tools.length === 0 ? [] : [{ label: 'Tools', text: list(tools) }]),
    { label: 'Git', text: GIT_WORDS[git] },
  ];
}

function knownRows(theme: Theme, { size, written }: KnownProject, running: string): Row[] {
  const sizeRow = { label: 'Size', text: shortened(theme, size, LONGEST_VALUE) };
  if (written === undefined) return [sizeRow];
  const { version, on, off, waiting } = written;
  const before = shortened(theme, version, LONGEST_VALUE);
  return [
    { label: 'Version', text: version === running ? running : `set up with ${before}, this is ${running}` },
    sizeRow,
    { label: 'Parts', text: `${String(on.length)} on, ${String(off.length)} off` },
    ...(waiting === 0 ? [] : [openRow(waiting)]),
  ];
}

function openRow(waiting: number): Row {
  const text =
    waiting === 1 ? '1 file waits for your decision' : `${String(waiting)} files wait for your decision`;
  return { label: 'Open', role: 'look', text: toned('look', text) };
}

function answersTo(facts: StartFacts, running: string): readonly Choice<Answer>[] {
  if (facts.kind === 'new') {
    return [
      { value: 'setup', label: 'Set up this project' },
      { value: 'look', label: 'Look first, change nothing' },
      SCAN,
    ];
  }
  if (facts.kind !== 'known') return [SCAN];
  const check: Choice<Answer> = { value: 'check', label: 'Check' };
  const isCurrent = facts.written?.version === running;
  return [
    ...(isCurrent
      ? [check, { value: 'update', label: 'Update' } as const]
      : [{ value: 'update', label: `Update to ${running}` } as const, check]),
    // Without the record nobody can say which parts are on.
    ...(facts.written === undefined ? [] : [{ value: 'parts', label: 'Turn parts on or off' } as const]),
    { value: 'remove', label: 'Remove' },
  ];
}

const LINES: Readonly<Record<Exclude<Answer, 'scan' | 'parts'>, readonly string[]>> = {
  setup: [WORDS.setup],
  look: [WORDS.setup, '--dry-run'],
  update: [WORDS.update],
  check: [WORDS.check],
  remove: [WORDS.remove],
};

// The command line an answer stands for, or undefined when the person stops at a further question.
async function commandLine(
  session: Session,
  theme: Theme,
  facts: StartFacts,
  answer: Answer,
): Promise<readonly string[] | undefined> {
  const { cwd, debug } = session.flags();
  const debugging = debug === true ? ['--debug'] : [];
  if (answer === 'scan') {
    const folder = await downloadedFolder(session, theme);
    return folder === undefined ? undefined : [...debugging, WORDS.scan, folder];
  }
  const line = answer === 'parts' ? await partLine(session, facts) : LINES[answer];
  return line === undefined
    ? undefined
    : [...debugging, ...(cwd === undefined ? [] : ['--cwd', cwd]), ...line];
}

// A folder dragged into the window arrives as a shell would want it: in quotes, or with a backslash before each space.
// The name as typed comes first, since a real name may hold either.
function namesIn(typed: string): string[] {
  const bare = typed.replace(/^(['"])(.*)\1$/, '$2');
  return process.platform === 'win32' ? [typed, bare] : [typed, bare, bare.replace(/\\(.)/g, '$1')];
}

// No shell reads this answer, so the `~` of the home folder is ours to resolve.
async function downloadedFolder({ context, flags }: Session, theme: Theme): Promise<string | undefined> {
  const from = path.resolve(context.cwd, flags().cwd ?? '.');
  for (;;) {
    const typed = (await context.prompter.text('Which folder?'))?.trim();
    if (typed === undefined) return undefined;
    const folder = namesIn(typed)
      .filter((name) => name !== '')
      .map((name) =>
        path.resolve(
          from,
          name.replace(/^~(?=$|[\\/])/, () => context.home),
        ),
      )
      .find(isFolder);
    if (folder !== undefined) return folder;
    context.output.stdout(page(fold(theme, 'There is no folder with this name. Try again.')));
  }
}

async function partLine({ context, catalog }: Session, facts: StartFacts): Promise<string[] | undefined> {
  const on = facts.kind === 'known' ? (facts.written?.on ?? []) : [];
  const parts = [...catalog.modules.keys()].filter((id) => id !== BASE);
  const choices = parts.map((id): Choice<string> => {
    const about = PART_LINES[id];
    const hint = on.includes(id) ? 'on' : 'off';
    return { value: id, label: id, hint, ...(about === undefined ? {} : { about }) };
  });
  const part = await context.prompter.select('Which part?', choices, parts[0] ?? '');
  return part === undefined ? undefined : [WORDS.parts, on.includes(part) ? 'off' : 'on', part];
}
