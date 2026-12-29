import { PACKAGE_JSON, scriptNames } from '../detect-node.js';
import { folderOf } from '../import-blocks.js';
import type { CheckContext } from './check-context.js';
import { memo, once } from './memo.js';

/** The least share of letter pairs that two script names have in common when one may be meant for the other. */
const CLOSE = 0.5;
/** A longer name gets no suggestion, so that comparing hostile names stays quick. */
const MAX_NAME = 100;

/** The scripts of one package.json. */
export interface Scripts {
  readonly names: ReadonlySet<string>;
  /** The script whose name is closest to one that is not there, or undefined when none is close. */
  readonly closest: (name: string) => string | undefined;
}

/** The scripts of the project's packages, each package.json read once. */
export interface PackageScripts {
  /** Undefined where the package.json in a folder cannot be read. */
  readonly scriptsIn: (folder: string) => Scripts | undefined;
  /** Another package's folder that has a script. */
  readonly holderOf: (name: string, folder: string) => string | undefined;
  /** Whether a package doctor did not read may have a script that no other has. */
  readonly isUnsure: () => boolean;
}

function pairs(text: string): Set<string> {
  return new Set(Array.from({ length: text.length - 1 }, (_, index) => text.slice(index, index + 2)));
}

// By letter pair, so that a name is compared only with the scripts that share one.
function closestIn(names: ReadonlySet<string>): Scripts['closest'] {
  const scripts = [...names]
    .filter(({ length }) => length <= MAX_NAME)
    .map((script) => ({ script, size: pairs(script).size }));
  const holders = new Map<string, number[]>();
  for (const [index, { script }] of scripts.entries()) {
    for (const pair of pairs(script)) {
      const same = holders.get(pair);
      if (same === undefined) holders.set(pair, [index]);
      else same.push(index);
    }
  }
  return (name) => {
    if (name.length > MAX_NAME) return undefined;
    const own = pairs(name);
    const shared = new Uint8Array(scripts.length);
    for (const index of [...own].flatMap((pair) => holders.get(pair) ?? [])) {
      shared[index] = (shared[index] ?? 0) + 1;
    }
    const scoreOf = (index: number, size: number): number =>
      (2 * (shared[index] ?? 0)) / (own.size + size || 1);
    const best = scripts
      .map(({ script, size }, index) => ({ script, score: scoreOf(index, size) }))
      .reduce((left, right) => (right.score > left.score ? right : left), { script: '', score: 0 });
    return best.score >= CLOSE ? best.script : undefined;
  };
}

/** Looks up the scripts of the project's packages, reading none before it is asked. */
export function packageScripts({ manifest, filesNamed, view }: CheckContext): PackageScripts {
  const scriptsIn = memo((folder): Scripts | undefined => {
    const found = manifest(folder);
    if (typeof found !== 'object') return undefined;
    const names = scriptNames(found.scripts);
    const closest = once(() => closestIn(names));
    return { names, closest: (name) => closest()(name) };
  });
  const folders = once(() => filesNamed(PACKAGE_JSON).map(folderOf));
  return {
    scriptsIn,
    holderOf: (name, folder) =>
      folders().find((one) => one !== folder && scriptsIn(one)?.names.has(name) === true),
    isUnsure: once(() => {
      const { capped, unread } = view.walk();
      // The checks may not read the package.json of a folder above the project, only see that it is there.
      const hasMoreAbove = view.above().some(({ real }) => real(PACKAGE_JSON).kind !== 'missing');
      return (
        capped || unread.length > 0 || hasMoreAbove || folders().some((one) => scriptsIn(one) === undefined)
      );
    }),
  };
}
