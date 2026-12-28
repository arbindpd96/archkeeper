import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from './helpers.js';

const FOLDER = path.join(REPO_ROOT, '.github/workflows');
const read = (file: string): string => readFileSync(path.join(FOLDER, file), 'utf8');
const WORKFLOW = read('bench.yml');
const actionsIn = (text: string): string[] =>
  [...text.matchAll(/uses: (\S+)/g)].map(([, action = '']) => action);
const STEPS = WORKFLOW.split(/^ {6}- /m).slice(1);

describe('the benchmark workflow', () => {
  it('starts only by hand', () => {
    const triggers = /^on:\n((?: .*\n)+)/m.exec(WORKFLOW)?.[1] ?? '';
    expect(triggers.match(/^ {2}\S.*$/gm)).toEqual(['  workflow_dispatch:']);
  });

  it('may only read the repository', () => {
    expect(WORKFLOW).toContain('\npermissions:\n  contents: read\n\n');
    expect(WORKFLOW.match(/permissions:/g)).toHaveLength(1);
    expect(WORKFLOW.match(/persist-credentials: false/g)).toHaveLength(2);
  });

  it('pins each action to a commit another workflow already uses', () => {
    const others = readdirSync(FOLDER).filter((file) => file !== 'bench.yml');
    const known = new Set(others.flatMap((file) => actionsIn(read(file))));
    const used = actionsIn(WORKFLOW);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((action) => !known.has(action) || !/@[0-9a-f]{40}$/.test(action))).toEqual([]);
  });

  it('puts no expression into a command', () => {
    const commands = STEPS.map((step) => /^(?: {8})?run: [\s\S]*/m.exec(step)?.[0] ?? '').filter(Boolean);
    expect(commands.length).toBeGreaterThan(5);
    expect(commands.filter((command) => command.includes('${{'))).toEqual([]);
  });

  it('gives the key to one step, and uploads only what passed the scan', () => {
    expect(WORKFLOW.match(/secrets\./g)).toHaveLength(1);
    expect(STEPS.filter((step) => step.includes('secrets.')).map((step) => step.split('\n')[0])).toEqual([
      'name: Run the benchmark',
    ]);
    const uploads = STEPS.filter((step) => step.includes('actions/upload-artifact@'));
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toContain("steps.scan.outcome == 'success'");
  });
});
