#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { exitWith } from './lib.mjs';
import { MARKETPLACE_FILE, PLUGIN_FILE, PLUGIN_FOLDER, pluginProblems } from './plugin-rules.mjs';
import './ts-resolve.mjs';

const { BRAND } = await import('../src/core/brand.ts');
const { kitReader } = await import('../src/cli/kit.ts');
const { loadCatalog } = await import('../src/core/loader.ts');
const { render } = await import('../src/core/render.ts');
const { STACKS } = await import('../src/core/schema-parts.ts');
const { TOOLS } = await import('../src/core/stack-profile.ts');

const USAGE = 'Usage: node scripts/build-plugin.mjs [--check] [<folder>]';
const SOURCE = path.resolve(import.meta.dirname, '..');
const PROJECT_FOLDER = '.claude/';
const CARRIED = ['.claude/skills/', '.claude/agents/'];

/** Loads every module. The plugin carries no hook, so an unbuilt hook bundle reads as empty and needs no build. */
function readModules() {
  const read = kitReader(SOURCE);
  const ids = readdirSync(path.join(SOURCE, 'modules'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const catalog = loadCatalog(ids, (file) => (file.startsWith('dist/hooks/') ? '' : read(file)));
  return [...catalog.modules.values()];
}

/** A module cut down to the skills and agents it owns, whatever stack or tools they are for. */
function carriedPart(kit) {
  const files = kit.manifest.files
    .filter(({ strategy, to }) => strategy === 'owned' && CARRIED.some((folder) => to.startsWith(folder)))
    .map((file) => ({ ...file, when: undefined }));
  return { ...kit, manifest: { ...kit.manifest, files } };
}

/** Renders the modules' skills and agents as `init` does, by their path in the plugin. */
function componentFiles() {
  const tree = render(readModules().map(carriedPart), { stack: STACKS, tools: TOOLS }, BRAND);
  return [...tree].map(([file, [entry]]) => [
    `${PLUGIN_FOLDER}/${file.slice(PROJECT_FOLDER.length)}`,
    entry.content,
  ]);
}

/** The two manifests, from the brand and package.json. No version in the marketplace: plugin.json's would win. */
function manifestFiles() {
  const { version, license, repository } = JSON.parse(
    readFileSync(path.join(SOURCE, 'package.json'), 'utf8'),
  );
  const url = repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
  const owner = { name: new URL(url).pathname.split('/')[1] };
  const description =
    'Skills for feature memory, recorded decisions and the architecture map. The plugin has no hooks, rules or ' +
    `settings: run npx ${BRAND.npmName} init in a project for those.`;
  const plugin = {
    name: BRAND.pluginName,
    version,
    description,
    author: owner,
    homepage: url,
    repository: url,
    license,
  };
  const marketplace = {
    name: BRAND.marketplaceName,
    owner,
    description: `The ${BRAND.displayName} plugin for Claude Code. ${BRAND.disclaimer}`,
    plugins: [{ name: BRAND.pluginName, source: `./${PLUGIN_FOLDER}`, description }],
  };
  const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
  return [
    [MARKETPLACE_FILE, json(marketplace)],
    [PLUGIN_FILE, json(plugin)],
  ];
}

/** Lists everything under the plugin's folder and the marketplace's that is no folder, with forward slashes. */
function filesOnDisk(root) {
  return [PLUGIN_FOLDER, path.dirname(MARKETPLACE_FILE)].flatMap((folder) => {
    const from = path.join(root, folder);
    if (!existsSync(from)) return [];
    return readdirSync(from, { recursive: true, withFileTypes: true })
      .filter((entry) => !entry.isDirectory())
      .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  });
}

/** Exits 1 naming each file under `root` that is missing, extra or not byte for byte as built. */
function check(root, files) {
  const extra = filesOnDisk(root).filter((file) => !files.has(file));
  const differs = [...files].filter(([file, content]) => {
    const target = path.join(root, file);
    return !existsSync(target) || !readFileSync(target).equals(Buffer.from(content));
  });
  const wrong = [
    ...differs.map(([file]) => `${file} is missing or differs from the build`),
    ...extra.map((file) => `${file} is not in the build`),
  ];
  if (wrong.length === 0) return;
  exitWith(
    `build-plugin: the plugin does not match its sources (ADR-0016).\n${wrong.sort().join('\n')}\n` +
      'Run node scripts/build-plugin.mjs and commit both folders with the release.',
    1,
  );
}

/** Whether the plugin's folder under `root` is an earlier build, going by the name in its manifest. */
function isEarlierBuild(root) {
  try {
    return JSON.parse(readFileSync(path.join(root, PLUGIN_FILE), 'utf8')).name === BRAND.pluginName;
  } catch {
    return false;
  }
}

/** Writes the build under `root`, first removing an earlier one; a plugin folder of another origin stays. */
function write(root, files) {
  if (existsSync(path.join(root, PLUGIN_FOLDER)) && !isEarlierBuild(root)) {
    exitWith(
      `build-plugin: ${path.join(root, PLUGIN_FOLDER)} is no earlier build of this plugin, so it was left as it is.\n` +
        'Move it away or name another folder.',
      1,
    );
  }
  rmSync(path.join(root, PLUGIN_FOLDER), { recursive: true, force: true });
  for (const [file, content] of files) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
}

const args = process.argv.slice(2);
const folders = args.filter((arg) => arg !== '--check');
if (folders.length > 1 || folders.some((folder) => folder.startsWith('-'))) exitWith(USAGE, 2);
const root = path.resolve(folders[0] ?? SOURCE);
const files = new Map([...manifestFiles(), ...componentFiles()]);
const problems = pluginProblems(files);
if (problems.length > 0) exitWith(`build-plugin: the build breaks its rules.\n${problems.join('\n')}`, 1);
if (args.includes('--check')) check(root, files);
else write(root, files);
process.stdout.write(
  `build-plugin: ${String(files.size)} files ${args.includes('--check') ? 'match' : 'written'}.\n`,
);
