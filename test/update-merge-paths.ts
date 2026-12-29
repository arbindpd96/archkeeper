import { readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND } from '../src/core/brand.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { dropBases, edit, kitWith, type NEXT } from './update-helpers.js';

/** The skill the next kit adds a last line to. */
export const WHY = '.claude/skills/why/SKILL.md';
const GUARD = `${TEST_BRAND.hookDir}/guard-bash.mjs`;
const SIDECAR = TEST_BRAND.sidecarSuffix;

/** The conflict {@link onKitLine} leaves in AGENTS.md. */
export const MARKED = [
  '<<<<<<< yours',
  '## My principles',
  '||||||| base',
  '## Principles',
  '=======',
  '## Principles for every change',
  `>>>>>>> ${BRAND.displayName}@1.1.0`,
].join('\n');

const IGNORES: typeof NEXT = {
  version: '1.1.0',
  catalog: kitWith({
    'modules/base/module.json': (text) => text.replace('"CLAUDE.local.md",', '"CLAUDE.local.md", "kit.tmp",'),
  }),
};

/** What the user does to an initialised project. */
export type Prepare = (dir: string) => void;

/** Edits the agent-rules block away from the line the next kit changes. */
export const inBlock: Prepare = (dir) => {
  edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
};
/** Edits the line of the agent-rules block the next kit changes. */
export const onKitLine: Prepare = (dir) => {
  edit(dir, 'AGENTS.md', (text) => text.replace('## Principles', '## My principles'));
};
/** Edits the why skill away from its end, where the next kit adds a line. */
export const inSkill: Prepare = (dir) => {
  edit(dir, WHY, (text) => text.replace('Answer in two to five sentences.', 'Answer in one sentence.'));
};
const atSkillEnd: Prepare = (dir) => {
  edit(dir, WHY, (text) => `${text}\nAsk Ada first.\n`);
};
const editing =
  (file: string, change: (text: string) => string): Prepare =>
  (dir) => {
    edit(dir, file, change);
  };
const crlf = (file: string): Prepare => editing(file, (text) => text.replaceAll('\n', '\r\n'));
/** One {@link Prepare} after another. */
export const all =
  (...steps: readonly Prepare[]): Prepare =>
  (dir) => {
    for (const step of steps) step(dir);
  };

/** One way an update meets a piece both sides changed, and what it leaves. */
export interface MergePath {
  readonly name: string;
  readonly file: string;
  readonly prepare: Prepare;
  readonly args?: readonly string[];
  readonly kit?: typeof NEXT;
  readonly op: string;
  readonly holds: readonly string[];
  readonly sidecars?: readonly string[];
  readonly conflicts?: readonly string[];
}

/** Every way an update meets a piece both sides changed. */
export const PATHS: readonly MergePath[] = [
  {
    name: 'a block both changed in different places',
    file: 'AGENTS.md',
    prepare: inBlock,
    op: 'merge AGENTS.md agent-rules',
    holds: ['Think hard before coding.', '\n## Principles for every change\n'],
  },
  {
    name: 'a skill both changed in different places',
    file: WHY,
    prepare: inSkill,
    op: `merge ${WHY}`,
    holds: ['Answer in one sentence.', 'Cite the newest decision first.'],
  },
  {
    name: 'a CRLF block',
    file: 'AGENTS.md',
    prepare: all(inBlock, crlf('AGENTS.md')),
    op: 'merge AGENTS.md agent-rules',
    holds: ['Think hard before coding.', '\r\n## Principles for every change\r\n'],
  },
  {
    name: 'a CRLF skill',
    file: WHY,
    prepare: all(inSkill, crlf(WHY)),
    op: `merge ${WHY}`,
    holds: ['Answer in one sentence.', 'Cite the newest decision first.\r\n'],
  },
  {
    name: 'the same lines of a block',
    file: 'AGENTS.md',
    prepare: onKitLine,
    op: 'conflict AGENTS.md agent-rules',
    holds: [`\n${MARKED}\n`],
    conflicts: ['AGENTS.md'],
  },
  {
    name: 'the same lines of a skill',
    file: WHY,
    prepare: atSkillEnd,
    op: `conflict ${WHY}`,
    holds: ['<<<<<<< yours\n', 'Ask Ada first.\n||||||| base\n', 'Cite the newest decision first.\n>>>>>>> '],
    conflicts: [WHY],
  },
  {
    name: 'the same lines of a block, with --conflict rej',
    file: 'AGENTS.md',
    prepare: onKitLine,
    args: ['--conflict', 'rej'],
    op: 'conflict AGENTS.md agent-rules',
    holds: ['\n## My principles\n'],
    conflicts: ['AGENTS.md.rej'],
  },
  {
    name: 'a block whose base copy is gone',
    file: 'AGENTS.md',
    prepare: all(inBlock, dropBases),
    op: 'sidecar AGENTS.md agent-rules',
    holds: ['Think hard before coding.', '\n## Principles\n'],
    sidecars: [`AGENTS.md${SIDECAR}`],
  },
  {
    name: 'a skill whose base copy was edited',
    file: WHY,
    prepare: all(inSkill, (dir) => {
      const folder = path.join(dir, TEST_BRAND.stateDir, 'base');
      for (const name of readdirSync(folder)) writeFileSync(path.join(folder, name), 'not a base copy');
    }),
    op: `sidecar ${WHY}`,
    holds: ['Answer in one sentence.'],
    sidecars: [`${WHY}${SIDECAR}`],
  },
  {
    name: 'a hook script, which is never merged',
    file: GUARD,
    prepare: editing(GUARD, (text) => `// mine\n${text}`),
    op: `sidecar ${GUARD}`,
    holds: ['// mine\n'],
    sidecars: [`${GUARD}${SIDECAR}`],
  },
  {
    name: 'a skill with a line that reads as a conflict marker',
    file: WHY,
    prepare: editing(WHY, (text) => `${text}\nTitle\n=======\n`),
    op: `sidecar ${WHY}`,
    holds: ['\nTitle\n=======\n'],
    sidecars: [`${WHY}${SIDECAR}`],
  },
  {
    name: 'an ignore block, in different places',
    file: '.gitignore',
    kit: IGNORES,
    prepare: editing('.gitignore', (text) => text.replace(`${TEST_BRAND.stateDir}/local/`, '$&\nmine.tmp')),
    op: 'merge .gitignore base',
    holds: ['\nkit.tmp\n', '\nmine.tmp\n'],
  },
  {
    name: 'the same lines of an ignore block, where git reads each line',
    file: '.gitignore',
    kit: IGNORES,
    prepare: editing('.gitignore', (text) => text.replace('CLAUDE.local.md', '$&\nmine.tmp')),
    op: 'sidecar .gitignore base',
    holds: ['\nmine.tmp\n'],
    sidecars: [`.gitignore${SIDECAR}`],
  },
];
