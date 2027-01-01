#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { exitWith } from './lib.mjs';
import {
  ICON_FILE,
  MARKETPLACE_FILE,
  PLUGIN_FILE,
  PLUGIN_FOLDER,
  pluginProblems,
  README_FILE,
} from './plugin-rules.mjs';
import './ts-resolve.mjs';

const { BRAND } = await import('../src/core/brand.ts');
const { brandScope, renderTemplate } = await import('../src/core/template.ts');
const { asLfText } = await import('../src/core/text.ts');
const { kitReader } = await import('../src/cli/kit.ts');
const { loadCatalog } = await import('../src/core/loader.ts');
const { render } = await import('../src/core/render.ts');
const { STACKS } = await import('../src/core/schema-parts.ts');
const { TOOLS } = await import('../src/core/stack-profile.ts');

const USAGE = 'Usage: node scripts/build-plugin.mjs [--check] [<folder>]';
const SOURCE = path.resolve(import.meta.dirname, '..');
const PROJECT_FOLDER = '.claude/';
const CARRIED = ['.claude/skills/', '.claude/agents/'];
// What only the plugin has lives here and not in modules/, which the npm package ships.
const OWN_SOURCES = path.join(import.meta.dirname, 'plugin');
const PLUGIN_ONLY = {
  'skill-setup.md': `${PLUGIN_FOLDER}/skills/setup/SKILL.md`,
  'readme.md': README_FILE,
};
const KEYWORDS = ['setup', 'guardrails', 'memory', 'decisions', 'architecture', 'agents'];
const RUNS_PROGRAM = new RegExp(String.raw`\bnpx (?:-y )?${BRAND.npmName}(?![\w@/.-])`, 'g');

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

/** The version, licence and repository of package.json, the repository as its URL and as `<owner>/<name>`. */
function packageFacts() {
  const { version, license, repository } = JSON.parse(
    readFileSync(path.join(SOURCE, 'package.json'), 'utf8'),
  );
  const url = repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
  return { version, license, url, slug: new URL(url).pathname.slice(1) };
}

/** Renders the files only the plugin has: the skill that starts the setup, and the README its listing shows. */
function pluginOnlyFiles({ slug }) {
  const scope = { brand: brandScope(BRAND), repository: slug };
  return Object.entries(PLUGIN_ONLY).map(([source, target]) => {
    const text = readFileSync(path.join(OWN_SOURCES, source), 'utf8');
    return [target, asLfText(renderTemplate(text, scope, `scripts/plugin/${source}`))];
  });
}

/** The icon, once it is in the repository: the build is complete without one. */
function iconFile() {
  const icon = path.join(OWN_SOURCES, 'icon.png');
  return existsSync(icon) ? [[ICON_FILE, readFileSync(icon)]] : [];
}

/** Names the released version wherever a text runs the program, so that the plugin never fetches any other. */
function pinned([file, text], { version }) {
  return [file, text.replace(RUNS_PROGRAM, `$&@${version}`)];
}

/** What users read before they install, naming agents only when the build has some. */
function describePlugin(components) {
  const hasAgents = components.some(([file]) => file.startsWith(`${PLUGIN_FOLDER}/agents/`));
  const parts = hasAgents ? 'commands and agents' : 'commands';
  return (
    `Sets up a project for Claude Code with one command, /${BRAND.pluginName}:setup: rules, notes that the next ` +
    'session starts from, recorded decisions, and guards that block many dangerous commands and likely secrets. You ' +
    `see the plan first. The plugin itself has ${parts}; the guards come from the setup.`
  );
}

/** The two manifests, from the brand and package.json. No version in the marketplace: plugin.json's would win. */
function manifestFiles(description, { version, license, url, slug }) {
  const owner = { name: slug.split('/')[0] };
  const plugin = {
    name: BRAND.pluginName,
    displayName: BRAND.displayName,
    version,
    description,
    author: owner,
    homepage: url,
    repository: url,
    license,
    keywords: KEYWORDS,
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

/** Whether a file is there with no link on the way: Claude Code refuses a path that leaves the plugin through one. */
function isRegularFile(root, file) {
  const parts = file.split('/');
  return parts.every((_part, index) => {
    const found = lstatSync(path.join(root, ...parts.slice(0, index + 1)), { throwIfNoEntry: false });
    return index === parts.length - 1 ? found?.isFile() : found?.isDirectory();
  });
}

/** Exits 1 naming each file under `root` that is missing, a link, extra or not byte for byte as built. */
function check(root, files) {
  const extra = filesOnDisk(root).filter((file) => !files.has(file));
  const differs = [...files].filter(
    ([file, content]) =>
      !isRegularFile(root, file) || !readFileSync(path.join(root, file)).equals(Buffer.from(content)),
  );
  const wrong = [
    ...differs.map(([file]) => `${file} is missing, is a link or differs from the build`),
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
const facts = packageFacts();
const components = [...componentFiles(), ...pluginOnlyFiles(facts)].map((entry) => pinned(entry, facts));
const files = new Map([...manifestFiles(describePlugin(components), facts), ...components, ...iconFile()]);
const problems = pluginProblems(files);
if (problems.length > 0) exitWith(`build-plugin: the build breaks its rules.\n${problems.join('\n')}`, 1);
if (args.includes('--check')) check(root, files);
else write(root, files);
process.stdout.write(
  `build-plugin: ${String(files.size)} files ${args.includes('--check') ? 'match' : 'written'}.\n`,
);
