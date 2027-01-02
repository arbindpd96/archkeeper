import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { INSPECT_KINDS, type InspectKind } from '../core/inspect/finding.js';
import type { ListedFinding } from '../core/inspect/listing.js';
import { inQuotes } from '../core/shown.js';
import { counted, placeOf } from '../core/text.js';
import { type InspectReport, SANDBOX } from './inspect-report.js';
import { mark } from './look/banner.js';
import { badge, finding, type Kind, rows, withCommand } from './look/blocks.js';
import { fold, page } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { meaningOf, OURS, wholeMeaning } from './scan-words.js';
import { shortFolder } from './screen.js';

const SHOWN = 5;
const PLAIN_PATH = /^[A-Za-z0-9._/:~-]+$/;
const PLAIN_WINDOWS_PATH = /^[A-Za-z0-9._/\\:~-]+$/;
// PowerShell ends a quote at a curly one as well, and fish reads a backslash inside it.
const QUOTABLE_PATH = /^(?!.*(?: {9}|\p{M}{5}|[^\P{Z} ]))[^'\\\u2018-\u201b\p{C}]+$/u;

const KINDS: Readonly<Record<InspectKind, readonly [kind: Kind, word: string]>> = {
  runs: ['danger', 'runs'],
  allows: ['look', 'allows'],
  sends: ['look', 'sends'],
  unknown: ['look', 'unknown'],
  note: ['note', 'note'],
};

const FOLDER_SANDBOX: Readonly<Record<InspectReport['sandbox']['folder'], string>> = {
  on: ' This folder turns it on.',
  off: ' This folder turns it off.',
  unset: '',
  unknown: ' This folder may change that: its settings could not be read in full.',
};

/** What the screen of a scan needs besides its report. */
export interface ScanScreen {
  /** The name of the scanned folder. */
  readonly folder: string;
  readonly verbose: boolean;
  readonly brand: Brand;
  readonly platform?: NodeJS.Platform;
}

/** What a scan found: the first findings, or all of them with `--verbose`. It never says that a folder is harmless. */
export function scanPage(theme: Theme, report: InspectReport, screen: ScanScreen): string {
  const { folder, verbose, brand } = screen;
  return page(
    mark(theme, 'scan', shortFolder(theme, folder), brand),
    report.startedInside ? startedInside(theme) : [],
    verdict(theme, report, brand),
    ...(verbose ? everything(theme, report) : firstFindings(theme, report, screen)),
    [
      ...rows(theme, [
        {
          label: 'Not read',
          text: verbose ? report.notLookedAt.join(', ') : 'the code, its packages and its install scripts',
        },
      ]),
      ...fold(theme, 'A short list is no proof that a project is harmless.'),
      ...fold(theme, 'Nothing was started, changed or sent.'),
    ],
  );
}

function startedInside(theme: Theme): string[] {
  const inside = 'You started inside this folder, so its code may have run already.';
  return [
    ...fold(theme, badge(theme, 'danger', inside)),
    ...fold(theme, 'Next time, start from your home folder.'),
  ];
}

const oursIn = ({ findings }: InspectReport): number => findings.filter(({ kit }) => kit).length;

// Without what is the kit's own. What the report leaves out counts like a stranger's.
function foundIn(report: InspectReport): number {
  return INSPECT_KINDS.reduce((sum, kind) => sum + report.counts[kind], -oursIn(report));
}

function verdict(theme: Theme, report: InspectReport, { displayName }: Brand): string[] {
  const { note, notChecked } = report.counts;
  const found = foundIn(report);
  const kind = found > note ? 'danger' : 'look';
  const unread = `Don't trust it yet: ${counted(notChecked, 'place')} could not be read.`;
  if (found + notChecked === 0) {
    const nothing = 'Found nothing that runs, is allowed or is sent.';
    return fold(
      theme,
      oursIn(report) === 0 ? nothing : `Found only hooks and commands of ${displayName}'s own.`,
    );
  }
  const places = found === 1 ? 'this place' : `these ${counted(found, 'place')}`;
  const first = `Look at ${places} before you open it.`;
  return [
    ...(found === 0 ? [] : fold(theme, badge(theme, kind, first))),
    ...(notChecked === 0 ? [] : fold(theme, badge(theme, 'look', unread))),
  ];
}

// The quote is never cut here: it says itself how much of a text is not shown.
function findingBlock(theme: Theme, found: ListedFinding, verbose: boolean): string[] {
  const { text, cut, hidesCommand, problem, fix } = found;
  const [kind, word] = KINDS[found.kind];
  const quote = text === null ? problem : inQuotes({ text, cut, ...(hidesCommand ? { hidesCommand } : {}) });
  const meaning = verbose ? wholeMeaning(found) : meaningOf(found);
  return finding(theme, {
    kind,
    word,
    place: placeOf(found),
    what: quote,
    meaning: found.kit && verbose ? `${OURS} ${meaning}` : meaning,
    ...(verbose ? { remedy: fix } : {}),
  });
}

// What is the kit's own comes last, so that it never stands before a stranger's.
function inOrder({ findings }: InspectReport): ListedFinding[] {
  const sorted = INSPECT_KINDS.flatMap((kind) => findings.filter((found) => found.kind === kind));
  return [...sorted.filter(({ kit }) => !kit), ...sorted.filter(({ kit }) => kit)];
}

// One row for all that is the kit's own, in the kit's words alone. `--verbose` lists each (ADR-0020, R7).
function ownRow(theme: Theme, { findings, kit }: InspectReport, { displayName }: Brand): string[] {
  const ours = findings.filter((found) => found.kit);
  const hooks = ours.filter(({ kind }) => kind === 'runs').length;
  const skills = ours.length - hooks;
  const parts = [
    { count: hooks, name: 'hook', does: "Hooks start by themselves and can run this project's own tools." },
    { count: skills, name: 'command', does: 'A command lets Claude use some tools without asking.' },
  ].filter(({ count }) => count > 0);
  if (parts.length === 0) return [];
  return finding(theme, {
    kind: 'note',
    word: 'ours',
    place: '',
    what: `${displayName} ${kit.running}: ${parts.map(({ count, name }) => counted(count, name)).join(' and ')}, unchanged`,
    meaning: parts.map(({ does }) => does).join(' '),
  });
}

function restLine(more: number, unread: number): string {
  if (more > 0) return `and ${String(more)} more. See them all with:`;
  return unread > 0 ? 'See what could not be read, and why, with:' : 'See each of them with:';
}

function firstFindings(theme: Theme, report: InspectReport, screen: ScanScreen): string[][] {
  const ours = oursIn(report);
  const shown = inOrder(report)
    .filter(({ kit }) => !kit)
    .slice(0, SHOWN);
  const more = foundIn(report) - shown.length;
  const unread = report.counts.notChecked;
  const command = npxLine('scan', '--verbose', folderWord(report.root, screen.platform));
  return [
    ...shown.map((found) => findingBlock(theme, found, false)),
    ownRow(theme, report, screen.brand),
    more + unread + ours > 0 ? withCommand(theme, restLine(more, unread), command) : [],
  ];
}

// The name of the folder comes from a stranger, and the person pastes this line into a shell.
function folderWord(root: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return PLAIN_WINDOWS_PATH.test(root) ? root : '<folder>';
  if (PLAIN_PATH.test(root)) return root;
  return QUOTABLE_PATH.test(root) ? `'${root}'` : '<folder>';
}

function everything(theme: Theme, report: InspectReport): string[][] {
  const { notChecked, leftOut, filesNotNamed, sandbox } = report;
  const left = [
    ...leftOut.map(({ file, count }) => `${String(count)} more in ${file}; read the file itself`),
    ...(filesNotNamed > 0 ? [`more files: ${String(filesNotNamed)}`] : []),
  ];
  const problemOf = (problem: string): string => problem.replace('1 MiB', '1 MB, so it was not read');
  return [
    ...inOrder(report).map((found) => findingBlock(theme, found, true)),
    ...notChecked.map((place) =>
      finding(theme, {
        kind: 'look',
        word: 'unread',
        place: placeOf(place),
        what: problemOf(place.problem),
      }),
    ),
    left.flatMap((line) => rows(theme, [{ label: 'Not shown', text: line }])),
    rows(theme, [
      {
        label: 'Sandbox',
        text: `${SANDBOX[sandbox.user]}${FOLDER_SANDBOX[sandbox.folder]} Hooks and local MCP servers run outside it.`,
      },
      { label: 'Based on', text: `Claude Code's documentation of ${report.docs}` },
      { label: 'Quotes', text: report.dataNotice },
    ]),
  ];
}
