import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { readBlob } from '../src/cli/blob-store.js';
import type { InstallOptions } from '../src/cli/install.js';
import { kitReader } from '../src/cli/kit.js';
import { loadModule, type ReadKitFile } from '../src/core/loader.js';
import { render } from '../src/core/render.js';
import type { RenderTree } from '../src/core/render-tree.js';
import { compareText } from '../src/core/text.js';
import { REPO_ROOT } from './helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const readRendered = kitReader(path.join(REPO_ROOT, 'test/fixtures/render'));

// dist/ is gitignored everywhere, so the fixture keeps its hook bundles in hook-bundles/.
const readFixture: ReadKitFile = (file) => readRendered(file.replace(/^dist\/hooks\//, 'hook-bundles/'));

/** The render fixture's three modules rendered for the test brand. */
export function fixtureTree(): RenderTree {
  const modules = ['core-docs', 'guard', 'servers'].map((id) => loadModule(id, readFixture));
  const values = { imports: { agents: '@AGENTS.md', design: '@Design\\ Docs/api.md' } };
  return render(modules, { stack: ['ts', 'python'], values }, TEST_BRAND);
}

/** Install options for the test brand and kit. */
export const OPTIONS: InstallOptions = {
  kit: { name: 'acmekit', version: '1.0.0' },
  modules: ['core-docs', 'guard', 'servers'],
  brand: TEST_BRAND,
};

interface Found {
  readonly file: string;
  /** As the folder's own list says it, so that nothing looks at the path a second time. */
  readonly isLink: boolean;
}

function foundUnder(dir: string, relative = ''): Found[] {
  const entries = readdirSync(path.join(dir, relative), { withFileTypes: true });
  return entries
    .flatMap((entry) => {
      const file = relative === '' ? entry.name : `${relative}/${entry.name}`;
      return entry.isDirectory() ? foundUnder(dir, file) : [{ file, isLink: entry.isSymbolicLink() }];
    })
    .sort((a, b) => compareText(a.file, b.file));
}

/** Every file under `dir` as a relative path with forward slashes, sorted, folders left out. */
export function filesUnder(dir: string): string[] {
  return foundUnder(dir).map(({ file }) => file);
}

function describeFile(dir: string, { file, isLink }: Found): string {
  const absolute = path.join(dir, file);
  if (isLink) return `-> ${readlinkSync(absolute)}\n`;
  const name = path.basename(file);
  if (file.startsWith(`${TEST_BRAND.stateDir}/base/`)) {
    return `<gzip blob of ${String(readBlob(name, readFileSync(absolute), TEST_BRAND).length)} characters>\n`;
  }
  // Snapshots are stored with LF on every OS, so a CR the kit keeps or writes must show as text.
  return readFileSync(absolute, 'utf8').replaceAll('\r', '<CR>');
}

/** A text with `<dir>` for the folder, also where JSON doubled the backslashes of a Windows path. */
export function withoutFolder(text: string, dir: string): string {
  return text.replaceAll(JSON.stringify(dir).slice(1, -1), '<dir>').replaceAll(dir, '<dir>');
}

/** The project as text for a snapshot: each file and its content; blobs are checked and summarised, backups left out. */
export function projectText(dir: string): string {
  const backups = `${TEST_BRAND.stateDir}/local/backup/`;
  return foundUnder(dir)
    .filter(({ file }) => !file.startsWith(backups))
    .map((found) => `=== ${found.file}\n${describeFile(dir, found)}`)
    .join('');
}
