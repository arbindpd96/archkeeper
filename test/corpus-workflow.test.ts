import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './helpers.js';

const WORKFLOW = readFileSync(path.join(REPO_ROOT, '.github/workflows/corpus.yml'), 'utf8');

describe('the corpus workflow', () => {
  it('starts only weekly and by hand', () => {
    const [, triggers = ''] = /\non:\n((?: {2}.*\n)+)/.exec(WORKFLOW) ?? [];
    expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map(([, name]) => name)).toEqual([
      'schedule',
      'workflow_dispatch',
    ]);
  });

  it('may only read, holds no secret and pins every action', () => {
    expect(WORKFLOW.match(/permissions:\n(?: +.*\n)+/g)).toEqual(['permissions:\n  contents: read\n']);
    expect(WORKFLOW).not.toMatch(/secrets\.|github\.token/);
    const checkouts = WORKFLOW.match(/uses: actions\/checkout@/g) ?? [];
    expect(WORKFLOW.match(/persist-credentials: false/g)).toHaveLength(checkouts.length);
    const actions = [...WORKFLOW.matchAll(/uses: (\S+)/g)].map(([, action = '']) => action);
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action).toMatch(/@[\da-f]{40}$/);
  });
});
