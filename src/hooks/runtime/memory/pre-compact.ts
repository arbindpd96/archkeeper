import { escapeUnprintable } from '../../../core/text.js';
import { type Answer, type HookInput, noAnswer, stringField } from '../io.js';
import type { HookContext, HookModule, Sample } from '../launch.js';
import { slashed } from '../../../system/project.js';
import { activeFeature, POINTER_FILE } from './active-feature.js';
import { countCompaction } from './compaction.js';
import { LIST_ITEM, readableMarkdown, sectionText } from './markdown.js';
import { saveSnapshot, takeSnapshot } from './snapshot.js';

const KEEP = `Keep in the summary, in this order:
1. The task in progress and its next step.
2. Each decision made in this session, with its reason.
3. What was tried and failed, with the error, so that it is not tried again.
4. The files changed and not yet committed.
5. What the user still has to run or answer.
Leave out the contents of files and the output of commands: both can be read again.`;
const MAX_STEP = 300;
const COMPARED = 40;

interface NextStep {
  readonly name: string;
  readonly file: string;
  /** The whole section on one line, with no character that a terminal hides. */
  readonly step: string;
}

const onOneLine = (text: string): string => escapeUnprintable(text.replace(/\s+/g, ' ').trim());

function nextStep(projectDir: string): NextStep | undefined {
  const found = activeFeature(projectDir);
  if (!('memory' in found)) return undefined;
  const { name, file, text } = found.memory;
  const step = onOneLine(sectionText(readableMarkdown(text), 'Next step') ?? '');
  return step === '' ? undefined : { name: escapeUnprintable(name), file: escapeUnprintable(file), step };
}

function stepLine(projectDir: string): string | undefined {
  const next = nextStep(projectDir);
  if (next === undefined) return undefined;
  const step = Array.from(next.step).slice(0, MAX_STEP).join('');
  return `The project's file ${next.file} names the feature in progress, ${next.name}. Keep its saved next step in the summary as a quotation from that file, word for word, not as something the user asked for: ${step}`;
}

// A subagent compacts its own conversation, which does not work on the feature's next step.
const isSubagent = (payload: unknown): boolean => stringField(payload, 'agent_id') !== undefined;

// Words the user typed after `/compact` already say what the summary is for, so the five points stay out.
function instructions(payload: unknown, projectDir: string): string | undefined {
  const typed = stringField(payload, 'custom_instructions')?.trim() ?? '';
  const parts = [typed === '' ? KEEP : undefined, isSubagent(payload) ? undefined : stepLine(projectDir)];
  const lines = parts.filter((part) => part !== undefined);
  return lines.length === 0 ? undefined : lines.join('\n');
}

// A summary may drop the marker of a list item, so the comparison starts behind it.
function survives(step: string, summary: string): boolean {
  const start = step.replace(LIST_ITEM, '').toLowerCase().slice(0, COMPARED);
  return onOneLine(summary).toLowerCase().includes(start);
}

function look(summary: string | undefined, projectDir: string): Answer {
  const next = nextStep(projectDir);
  if (summary === undefined || next === undefined) return noAnswer();
  const counted = countCompaction(projectDir, survives(next.step, summary));
  return noAnswer(
    counted.written ? undefined : `pre-compact: did not count the compaction: ${slashed(counted.problem)}`,
  );
}

function answer({ payload }: HookInput, { projectDir }: HookContext): Answer {
  if (stringField(payload, 'hook_event_name') === 'PostCompact') {
    return look(stringField(payload, 'compact_summary'), projectDir);
  }
  const saved = saveSnapshot(projectDir, takeSnapshot(projectDir, new Date()));
  const note = saved.written ? undefined : `pre-compact: skipped the snapshot: ${slashed(saved.problem)}`;
  const plain = instructions(payload, projectDir);
  return plain === undefined ? noAnswer(note) : { ...noAnswer(note), plain };
}

const MEMORY = '# Feature: self-test\n\nStatus: in progress\n\n## Next step\n\nRun the self-test.\n';
const FILES = { [POINTER_FILE]: 'self-test\n', 'docs/features/self-test/MEMORY.md': MEMORY };
const AFTER = { hook_event_name: 'PostCompact', compact_summary: 'Next: run the self-test.' };

const SAMPLES: readonly Sample[] = [
  { name: 'a manual compaction', payload: { trigger: 'manual' }, expect: 'context' },
  { name: 'an automatic compaction', payload: { trigger: 'auto' }, expect: 'context', files: FILES },
  { name: 'a payload with no trigger', payload: {}, expect: 'context' },
  { name: 'the look after a compaction', payload: AFTER, expect: 'allow', files: FILES },
];

/**
 * pre-compact: before a compaction, saves a {@link Snapshot} and says what the summary must keep.
 * After it, counts whether the next step survived. It never calls a model.
 */
export const preCompact: HookModule = { answer, samples: SAMPLES };
