import { BRAND } from '../../../core/brand.js';
import { exactHash } from '../../../core/hash.js';
import { SLASH } from '../../../core/slash-names.js';
import { escapeUnprintable, isRecord } from '../../../core/text.js';
import { MEMORY_ASKED } from '../change-set.js';
import { type Answer, block, type HookInput, noAnswer, stopHookActive } from '../io.js';
import type { HookContext, HookModule, Sample } from '../launch.js';
import { sizeOf } from '../proof/weaker.js';
import { timeOf, type WorkChange, workChange } from '../proof/work-change.js';
import { isSmallChange, SMALL } from '../proof/work-pieces.js';
import { slashed } from '../../../system/project.js';
import { readJsonState, writeState } from '../state.js';
import { skillCommand } from '../skill-command.js';
import { isFeatureWork } from '../work-files.js';
import { activeFeature, confirmFirst, type FeatureMemory, POINTER_FILE } from './active-feature.js';

const NAMES_SHOWN = 3;

/** The work a Stop finds unsaved in the memory. */
interface UnsavedWork {
  readonly change: WorkChange;
  /** When the memory was saved. */
  readonly savedAt: number;
  /** The files saved after it, in path order. */
  readonly files: readonly string[];
}

/** What the last question was about, or the last stop that found all work in the notes. */
interface Asked {
  /** A hash of HEAD and the memory's path. With the files in it, each new one would ask again. */
  readonly askedFor: string;
  /** When the memory was saved that the question was about; none where nothing was asked. */
  readonly savedAt?: number;
  /** How many lines the work had then. */
  readonly lines: number;
}

// A deleted file has no time, so it is never named.
function unsavedWork(projectDir: string, memory: FeatureMemory): UnsavedWork | undefined {
  const savedAt = timeOf(projectDir, memory.file);
  const change = savedAt === undefined ? undefined : workChange(projectDir, isFeatureWork);
  if (savedAt === undefined || change === undefined) return undefined;
  const isUnsaved = (file: string): boolean => (timeOf(projectDir, file) ?? 0) > savedAt;
  const files = [...change.tracked, ...change.untracked].filter(isUnsaved).sort();
  return change.files.length === 0 ? undefined : { change, savedAt, files };
}

// The first question after a commit follows the rule for proof. Once the notes were saved, all work so far is in them
// but still not committed, so what was added since then counts. Claude may save them without being asked.
function nextAsked(projectDir: string, memory: FeatureMemory, unsaved: UnsavedWork): Asked | undefined {
  const { change, savedAt, files } = unsaved;
  const askedFor = exactHash([change.head ?? '', memory.file].join('\0'));
  const last = readJsonState(projectDir, MEMORY_ASKED);
  const isSame = isRecord(last) && last.askedFor === askedFor;
  if (isSame && last.savedAt === savedAt) return undefined;
  const { lines } = sizeOf(change);
  if (files.length === 0) return { askedFor, lines };
  const isLater = (file: string): boolean => files.includes(file);
  const isSmall = isSame
    ? Math.abs(lines - Number(last.lines)) <= SMALL
    : isSmallChange({
        ...change,
        tracked: change.tracked.filter(isLater),
        untracked: change.untracked.filter(isLater),
      });
  return isSmall ? undefined : { askedFor, savedAt, lines };
}

function reason(projectDir: string, memory: FeatureMemory, files: readonly string[]): string {
  const more = files.length > NAMES_SHOWN ? ` and ${String(files.length - NAMES_SHOWN)} more` : '';
  const changed = `${files.slice(0, NAMES_SHOWN).map(escapeUnprintable).join(', ')}${more}`;
  const command = skillCommand(projectDir, SLASH.save, BRAND, '');
  const record = command === '' ? 'Record' : `Run ${command} to record`;
  const ask = `${record} Done and Next step there, or tell the user why this needs no memory update.`;
  const file = escapeUnprintable(memory.file);
  return `${BRAND.displayName} feature memory: ${changed} changed after ${file} was last saved. ${ask} ${confirmFirst('editing that file')}`;
}

function answer(input: HookInput, context: HookContext): Answer {
  if (stopHookActive(input.payload)) return noAnswer();
  const found = activeFeature(context.projectDir);
  if (!('memory' in found)) return noAnswer();
  const unsaved = unsavedWork(context.projectDir, found.memory);
  const asked = unsaved && nextAsked(context.projectDir, found.memory, unsaved);
  if (unsaved === undefined || asked === undefined) return noAnswer();
  const saved = writeState(context.projectDir, MEMORY_ASKED, `${JSON.stringify(asked)}\n`);
  if (!saved.written) {
    return noAnswer(`did not ask for the notes, since it could not record asking: ${slashed(saved.problem)}`);
  }
  if (asked.savedAt === undefined) return noAnswer();
  return block(reason(context.projectDir, found.memory, unsaved.files));
}

const MEMORY =
  '# Feature: self-test\n\nStatus: in progress | Branch: main\n\n## Next step\n\nRun the self-test.\n';
const FEATURE = { [POINTER_FILE]: 'self-test\n', 'docs/features/self-test/MEMORY.md': MEMORY, 'a.ts': 'x\n' };

const SAMPLES: readonly Sample[] = [
  {
    name: 'a stop while a Stop hook already keeps Claude working',
    payload: { stop_hook_active: true },
    expect: 'allow',
    files: FEATURE,
  },
  { name: 'a stop with no active feature', payload: { stop_hook_active: false }, expect: 'allow' },
  {
    name: 'a stop outside a git repository',
    payload: { stop_hook_active: false },
    expect: 'allow',
    files: FEATURE,
  },
];

/**
 * memory-stop: asks Claude to run /save when code changed after the active feature's MEMORY.md was last saved.
 * A small change needs no question, as for proof. It asks once for each commit, and again only once the notes were
 * saved and more than 10 lines followed. It lets Claude stop whenever it cannot tell.
 */
export const memoryStop: HookModule = { answer, samples: SAMPLES };
