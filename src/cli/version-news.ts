import { compareVersions, SEMVER } from '../core/version.js';
import { whyQuiet } from './update-report.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

interface News {
  /** Whether the project has the parts this is about, and no option or edit that takes it away. */
  readonly isFor: (isOn: (part: string) => boolean, planned: UpdatePlanned) => boolean;
  readonly text: string;
}

const MOST_NEWS = 3;

/** What a person notices of each version, the newest version and the weightiest line first. */
const NEWS: readonly (readonly [version: string, news: readonly News[]])[] = [
  [
    '0.5.0',
    [
      {
        isFor: (isOn) => isOn('proof'),
        text: 'After a larger change without a passed test or check, Claude is asked for one.',
      },
      {
        isFor: (isOn) => isOn('proof') && (isOn('feature-memory') || isOn('stop-check')),
        text: 'At the end of a turn it gets one message, not several.',
      },
      {
        isFor: (isOn, { options }) =>
          isOn('duplicate-check') && options.get('duplicate-check')?.codeList !== false,
        text: 'Claude gets a list of your TypeScript, JavaScript and Python functions.',
      },
    ],
  ],
];

/** What an update brings that a person notices, in at most three lines about parts that are on. */
export function versionNews(run: UpdateRun, planned: UpdatePlanned): string[] {
  const { from, modules } = planned;
  if (from === null || !SEMVER.test(from) || run.flags.restore !== undefined) return [];
  // A candidate brings what its release brings.
  const to = run.kit.version.replace(/-.*/, '');
  const isOn = (part: string): boolean =>
    modules.includes(part) && whyQuiet(part, planned, run.brand) === undefined;
  return NEWS.filter(([version]) => compareVersions(from, version) < 0 && compareVersions(version, to) <= 0)
    .flatMap(([, news]) => news.filter(({ isFor }) => isFor(isOn, planned)).map(({ text }) => text))
    .slice(0, MOST_NEWS);
}
