import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type CodingAgent, loadAgents } from '../core/agents.js';
import { type Catalog, type KitModule, loadCatalog, type ReadKitFile } from '../core/loader.js';
import { checkOwnFiles, withOwnFiles } from '../core/own-files.js';
import { loadPack } from '../core/pack.js';
import { codeOf } from './thrown.js';

/** The nearest folder above `fromUrl` that holds a package.json: the package root, both in src/ and in dist/. */
export function packageRoot(fromUrl: string = import.meta.url): string {
  let directory = path.dirname(fileURLToPath(fromUrl));
  while (!existsSync(path.join(directory, 'package.json'))) {
    const parent = path.dirname(directory);
    if (parent === directory) throw new Error(`No package.json found above ${fileURLToPath(fromUrl)}.`);
    directory = parent;
  }
  return directory;
}

/** Reads kit files by package-relative path under `root`; a file that does not exist reads as undefined. */
export function kitReader(root: string): ReadKitFile {
  return (file) => {
    try {
      return readFileSync(path.join(root, file), 'utf8');
    } catch (error) {
      if (codeOf(error) === 'ENOENT') return undefined;
      throw error;
    }
  };
}

/** Loads every folder under `<root>/packs` that holds a pack.json, such as `packs/languages/python`. */
export function readPacks(root: string, read: ReadKitFile): KitModule[] {
  return readdirSync(path.join(root, 'packs'), { recursive: true, encoding: 'utf8' })
    .filter((file) => path.basename(file) === 'pack.json')
    .map((file) => loadPack(`packs/${path.dirname(file).replaceAll('\\', '/')}`, read));
}

/** Loads every agent file in `<root>/packs/agents`, such as `packs/agents/codex.json`. */
function readAgents(root: string, read: ReadKitFile): CodingAgent[] {
  const ids = readdirSync(path.join(root, 'packs/agents'))
    .filter((file) => file.endsWith('.json'))
    .map((file) => path.basename(file, '.json'));
  return loadAgents(ids, read);
}

/** Loads the modules with these ids, and the presets, packs and agents under `root`, with every file read by `read`. */
export function loadKit(root: string, moduleIds: readonly string[], read: ReadKitFile): Catalog {
  const agents = readAgents(root, read);
  const catalog = loadCatalog(moduleIds, withOwnFiles(read, agents), readPacks(root, read), agents);
  checkOwnFiles(catalog);
  return catalog;
}

/** Loads and validates the modules, presets, packs and agents the package ships under `<root>`. */
export function readKit(root: string = packageRoot()): Catalog {
  const ids = readdirSync(path.join(root, 'modules'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  return loadKit(root, ids, kitReader(root));
}
