import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import builds, { hookBuilds } from '../tsdown.config.mjs';
import { REPO_ROOT } from './helpers.js';

interface NpmUpdates {
  readonly 'package-ecosystem': string;
  readonly ignore: readonly {
    readonly 'dependency-name': string;
    readonly versions?: readonly string[];
    readonly 'update-types'?: readonly string[];
  }[];
  readonly groups: Readonly<Record<string, { readonly patterns?: readonly string[] }>>;
}

const readText = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');

function npmUpdates(): NpmUpdates {
  const config = parse(readText('.github/dependabot.yml')) as { updates: NpmUpdates[] };
  const npm = config.updates.find((update) => update['package-ecosystem'] === 'npm');
  if (npm === undefined) throw new Error('.github/dependabot.yml has no npm updates');
  return npm;
}

/** The libraries the program inlines that package.json names, so Dependabot updates them by name. */
function inlinedDependencies(): string[] {
  const cli = [builds].flat().filter((build) => !hookBuilds.includes(build));
  const inlined = cli.flatMap((build) => build.deps?.onlyBundle ?? []).map(String);
  const { devDependencies } = JSON.parse(readText('package.json')) as {
    devDependencies: Record<string, string>;
  };
  return inlined.filter((name) => name in devDependencies);
}

describe('the Dependabot groups', () => {
  it('name tsdown and every inlined library exactly in the group that comes first', () => {
    const { groups, ignore } = npmUpdates();
    const [first, shipped] = Object.entries(groups)[0] ?? [];
    expect(first).toBe('shipped');
    const ignored = ignore
      .filter((entry) => entry.versions === undefined && entry['update-types'] === undefined)
      .map((entry) => entry['dependency-name']);
    const expected = ['tsdown', ...inlinedDependencies()].filter((name) => !ignored.includes(name));
    expect(expected).toContain('commander');
    expect(expected.filter((name) => !(shipped?.patterns ?? []).includes(name))).toEqual([]);
  });
});
