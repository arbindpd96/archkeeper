import { describe, expect, it } from 'vitest';
import { contentHash } from '../src/core/hash.js';
import type { FileEntry } from '../src/core/lock.js';
import { planInstall } from '../src/core/plan.js';
import { planUpdate } from '../src/core/update-plan.js';
import { fixtureCopy } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { applied, CONTEXT, fileEntry, OWNS_ALL, snapshotOf, treeOf } from './plan-fixtures.js';
import { configure, edit, LOCK, read } from './update-helpers.js';

const DECISIONS = 'docs/decisions.md';
const EDITED = '# Decisions\n\n- Postgres, for the team.\n';
const KEPT = 'create-only files stay after the kit stops writing them';

// A lock entry that calls the doc owned, with the hash of the text the user committed as its base.
const forged = (entry: FileEntry | undefined): FileEntry => ({
  module: entry?.module ?? 'knowledge',
  strategy: 'owned',
  base: contentHash(EDITED),
});

describe('update takes which files are docs from the catalog, not the untrusted lock (#40, ADR-0014)', () => {
  const first = planInstall(
    treeOf([DECISIONS, fileEntry('# Decisions\n', 'create-only')]),
    snapshotOf(),
    undefined,
    CONTEXT,
  );
  const files = new Map(first.lock.files).set(DECISIONS, forged(first.lock.files.get(DECISIONS)));
  const input = {
    tree: treeOf(),
    snapshot: new Map([...applied(snapshotOf(), first), ...snapshotOf({ [DECISIONS]: EDITED })]),
    lock: { ...first.lock, files },
    ownership: OWNS_ALL,
  };

  it("keeps a left-out module's doc whose lock entry says owned, with a base equal to its text", () => {
    const ownership = { ...OWNS_ALL, isCreateOnly: (path: string) => path === DECISIONS };
    const plan = planUpdate({ ...input, ownership }, CONTEXT);
    expect(plan.writes.has(DECISIONS)).toBe(false);
    expect(plan.ops.find((op) => op.path === DECISIONS)).toMatchObject({ kind: 'skip', reason: KEPT });
  });

  it('deletes it without the catalog, as the forged lock asks', () => {
    expect(planUpdate(input, CONTEXT).writes.get(DECISIONS)).toBeNull();
  });
});

describe("update keeps the team's decision log end to end (#40)", () => {
  it('leaves the edited log in place once a config change leaves knowledge out and the lock calls it owned', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    edit(dir, DECISIONS, () => EDITED);
    configure(dir, { modules: { remove: ['knowledge'] } });
    edit(dir, LOCK, (text) => {
      const lock = JSON.parse(text) as { files: Record<string, FileEntry> };
      lock.files[DECISIONS] = forged(lock.files[DECISIONS]);
      return `${JSON.stringify(lock, null, 2)}\n`;
    });
    const result = await runUpdate(dir, ['--yes', '--verbose']);
    expect(result.code).toBe(0);
    expect(read(dir, DECISIONS)).toBe(EDITED);
  });
});
