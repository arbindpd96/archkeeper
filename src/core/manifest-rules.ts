import { BRAND } from './brand.js';
import type { Finding } from './errors.js';
import { jsonPath } from './issues.js';
import { GITIGNORE_FILE, MCP_FILE, type ModuleManifest, SETTINGS_FILE } from './manifest-schema.js';
import { foldedPath } from './paths.js';
import { type KitFolders, reservedTarget, type TargetProblem } from './targets.js';

type Rule = (manifest: ModuleManifest) => Finding | undefined;

const PLUGIN_FOLDERS = ['.claude/skills/', '.claude/agents/'];
const HOOK_FOLDER = '{{brand.hookDir}}';
const RETIRED_BUNDLE = /^\{\{brand\.hookDir\}\}\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.mjs$/;
const RETIRED_HINT =
  'remove it from retired: update deletes a retired file, and a module that writes it would lose it';
// A target can name a kit folder through a brand variable, spaced or not; render checks the brand it is given.
const TEMPLATED_FOLDERS: KitFolders = {
  stateDir: '{{brand.stateDir}}',
  hookDir: '{{brand.hookDir}}',
  sidecarSuffix: '{{brand.sidecarSuffix}}',
  legacySlugs: [],
};

function finding(path: readonly PropertyKey[], problem: string, hint: string): Finding {
  return { location: jsonPath(path), problem, hint };
}

function firstDuplicate(values: readonly string[]): { index: number; first: number } | undefined {
  const seen = new Map<string, number>();
  for (const [index, value] of values.entries()) {
    const first = seen.get(value);
    if (first !== undefined) return { index, first };
    seen.set(value, index);
  }
  return undefined;
}

const demoOrInternal: Rule = ({ demo, internal }) => {
  if ((demo === undefined) !== (internal === undefined)) return undefined;
  const problem =
    demo === undefined ? 'declares neither demo nor internal' : 'declares both demo and internal';
  return finding(
    demo === undefined ? [] : ['internal'],
    problem,
    'declare demo {tape, section} for a user-facing module, or internal: true for one without its own feature',
  );
};

const uniqueLists: Rule = (manifest) => {
  const lists = {
    requires: manifest.requires,
    conflicts: manifest.conflicts,
    presets: manifest.presets,
    files: manifest.files.map((entry) => entry.to),
    retired: manifest.retired,
    blocks: manifest.blocks.map((entry) => `${entry.file}#${entry.id}`),
    hooks: manifest.hooks.map((entry) => `${entry.event} ${entry.script}`),
    mcpServers: manifest.mcpServers.map((entry) => entry.name),
    'permissions.allow': manifest.permissions.allow ?? [],
    'permissions.ask': manifest.permissions.ask ?? [],
    'permissions.deny': manifest.permissions.deny ?? [],
  };
  for (const [name, values] of Object.entries(lists)) {
    const duplicate = firstDuplicate(values);
    if (duplicate === undefined) continue;
    const path = [...name.split('.'), duplicate.index];
    return finding(path, `repeats entry ${String(duplicate.first)}`, 'list each entry once');
  }
  return undefined;
};

const noSelfReference: Rule = ({ id, requires, conflicts }) => {
  const required = requires.indexOf(id);
  if (required !== -1) return finding(['requires', required], 'names the module itself', 'remove it');
  const conflicting = conflicts.indexOf(id);
  if (conflicting !== -1) return finding(['conflicts', conflicting], 'names the module itself', 'remove it');
  const both = requires.findIndex((other) => conflicts.includes(other));
  if (both === -1) return undefined;
  return finding(
    ['conflicts', conflicts.indexOf(requires[both] ?? '')],
    'is also in requires',
    'keep it in one list',
  );
};

const pluginTargets: Rule = ({ files }) => {
  const index = files.findIndex(
    (entry) => entry.target === 'plugin' && !PLUGIN_FOLDERS.some((folder) => entry.to.startsWith(folder)),
  );
  if (index === -1) return undefined;
  return finding(
    ['files', index, 'target'],
    'is plugin for a file outside .claude/skills/ and .claude/agents/',
    'use project: the plugin carries only skills and agents (ADR-0016)',
  );
};

// init leaves out whole modules, so it would write the plugin file of a mixed one into the project.
const oneTarget: Rule = ({ files }) => {
  const index = files.findIndex((entry) => entry.target === 'plugin');
  if (index === -1 || files.every((entry) => entry.target === 'plugin')) return undefined;
  return finding(
    ['files', index, 'target'],
    'is plugin in a module that also has files for the project',
    'move the files for the plugin to a module of their own',
  );
};

function spaced(target: string): string {
  return target.replaceAll(/\{\{\s*([^{}]*?)\s*\}\}/g, '{{$1}}');
}

/** Why a target template names a path no module may write, such as a kit state file, or undefined. */
export function reservedProblem(target: string): TargetProblem | undefined {
  const to = spaced(target);
  return reservedTarget(to, BRAND) ?? reservedTarget(to, TEMPLATED_FOLDERS);
}

const reservedTargets: Rule = ({ files }) => {
  for (const [index, entry] of files.entries()) {
    if (entry.strategy === 'json') continue;
    const reserved = reservedProblem(entry.to);
    if (reserved !== undefined) return finding(['files', index, 'to'], reserved.problem, reserved.hint);
  }
  return undefined;
};

// Every path a module writes as a target template, its hook bundles in the hook folder included.
function writtenTargets(manifest: ModuleManifest): Set<string> {
  const bundles = manifest.hooks.map(
    ({ script }) => `${HOOK_FOLDER}/${script.slice(script.lastIndexOf('/') + 1)}`,
  );
  return new Set(
    [...manifest.files.map((entry) => entry.to), ...bundles].map((to) => foldedPath(spaced(to))),
  );
}

// A retired path is an owned file a module once wrote: a target the rules allow, or a bundle in the hook folder.
const retiredTargets: Rule = (manifest) => {
  const written = writtenTargets(manifest);
  for (const [index, path] of manifest.retired.entries()) {
    if (written.has(foldedPath(spaced(path)))) {
      return finding(['retired', index], 'is a file this module still writes', RETIRED_HINT);
    }
    if (RETIRED_BUNDLE.test(spaced(path))) continue;
    const reserved = reservedProblem(path);
    if (reserved !== undefined) return finding(['retired', index], reserved.problem, reserved.hint);
  }
  return undefined;
};

/**
 * The first retired path of a module in `manifests` that another module still writes, with the manifest it is in,
 * since update would delete that module's file while it is as the kit wrote it.
 */
export function retiredClash(
  manifests: readonly ModuleManifest[],
): { readonly id: string; readonly finding: Finding } | undefined {
  for (const manifest of manifests) {
    for (const [index, path] of manifest.retired.entries()) {
      const writer = manifests.find(
        (other) => other !== manifest && writtenTargets(other).has(foldedPath(spaced(path))),
      );
      if (writer === undefined) continue;
      const problem = `is a file module ${writer.id} still writes`;
      return { id: manifest.id, finding: finding(['retired', index], problem, RETIRED_HINT) };
    }
  }
  return undefined;
}

// An allow rule skips the prompt, and a narrow-looking one can still give a shell (Bash(node:*)), the agent's own
// guards (Edit(.claude/**)) or files outside the project. No module needs one yet, so none is accepted.
const noAllowRules: Rule = ({ permissions }) => {
  if ((permissions.allow ?? []).length === 0) return undefined;
  return finding(
    ['permissions', 'allow', 0],
    'adds an allow rule, which lets the agent skip the permission prompt',
    'remove it, or move it to ask: modules add no allow rules until one needs a reviewed rule shape (ADR-0014)',
  );
};

function declares(manifest: ModuleManifest, strategy: 'blocks' | 'json', to: string): boolean {
  return manifest.files.some((entry) => entry.strategy === strategy && entry.to === to);
}

const blocksDeclared: Rule = (manifest) => {
  const index = manifest.blocks.findIndex((entry) => !declares(manifest, 'blocks', entry.file));
  if (index === -1) return undefined;
  return finding(
    ['blocks', index, 'file'],
    'is not declared in files with the blocks strategy',
    `add {to: "${manifest.blocks[index]?.file ?? ''}", strategy: "blocks", target: "project"} to files`,
  );
};

function hasRules({ permissions }: ModuleManifest): boolean {
  return [permissions.allow, permissions.ask, permissions.deny].some((list) => (list ?? []).length > 0);
}

function undeclaredJson(manifest: ModuleManifest): { field: string; file: string } | undefined {
  const { hooks, mcpServers } = manifest;
  if (hooks.length > 0 && !declares(manifest, 'json', SETTINGS_FILE)) {
    return { field: 'hooks', file: SETTINGS_FILE };
  }
  if (hasRules(manifest) && !declares(manifest, 'json', SETTINGS_FILE)) {
    return { field: 'permissions', file: SETTINGS_FILE };
  }
  if (mcpServers.length > 0 && !declares(manifest, 'json', MCP_FILE)) {
    return { field: 'mcpServers', file: MCP_FILE };
  }
  return undefined;
}

const jsonDeclared: Rule = (manifest) => {
  const missing = undeclaredJson(manifest);
  if (missing === undefined) return undefined;
  return finding(
    [missing.field],
    `needs ${missing.file} declared in files with the json strategy`,
    `add {to: "${missing.file}", strategy: "json", target: "project"} to files`,
  );
};

function getsContent(manifest: ModuleManifest, { strategy, to }: ModuleManifest['files'][number]): boolean {
  if (strategy === 'blocks') {
    return (
      manifest.blocks.some((block) => block.file === to) ||
      (to === GITIGNORE_FILE && manifest.gitignore.length > 0)
    );
  }
  if (strategy !== 'json') return true;
  return to === MCP_FILE ? manifest.mcpServers.length > 0 : manifest.hooks.length > 0 || hasRules(manifest);
}

// A declared blocks or json file with nothing for it would render an empty block or a bare {} entry.
const declaredFilesFilled: Rule = (manifest) => {
  const index = manifest.files.findIndex((entry) => !getsContent(manifest, entry));
  if (index === -1) return undefined;
  return finding(
    ['files', index],
    'declares a file this module puts nothing into',
    'remove the entry, or add the blocks, gitignore lines, hooks, permissions or mcpServers it holds',
  );
};

const gitignoreDeclared: Rule = (manifest) => {
  if (manifest.gitignore.length === 0) return undefined;
  if (!declares(manifest, 'blocks', GITIGNORE_FILE)) {
    return finding(
      ['gitignore'],
      `needs ${GITIGNORE_FILE} declared in files with the blocks strategy`,
      `add {to: "${GITIGNORE_FILE}", strategy: "blocks", target: "project"} to files`,
    );
  }
  const clash = manifest.blocks.findIndex(
    (entry) => entry.file === GITIGNORE_FILE && entry.id === manifest.id,
  );
  if (clash === -1) return undefined;
  return finding(
    ['blocks', clash, 'id'],
    'is the block the gitignore lines go to',
    'give this block another id',
  );
};

function whenOptionFinding(
  manifest: ModuleManifest,
  when: ModuleManifest['when'],
  path: readonly PropertyKey[],
): Finding | undefined {
  for (const [name, value] of Object.entries(when?.options ?? {})) {
    const spec = Object.hasOwn(manifest.options, name) ? manifest.options[name] : undefined;
    const location = [...path, 'options', name];
    if (spec === undefined) {
      const known = Object.keys(manifest.options).join(', ') || 'none yet';
      return finding(
        location,
        'is not an option of this module',
        `declare it in options (declared: ${known})`,
      );
    }
    if (spec.type !== 'boolean' && spec.type !== 'string') {
      return finding(
        location,
        `is a ${spec.type} option`,
        'compare a boolean or string option: a when can compare only those',
      );
    }
    if (spec.type !== typeof value) {
      return finding(
        location,
        `is compared with a ${typeof value}`,
        `compare it with a ${spec.type}, its option type`,
      );
    }
  }
  return undefined;
}

const whenOptions: Rule = (manifest) => {
  const own = whenOptionFinding(manifest, manifest.when, ['when']);
  if (own !== undefined) return own;
  for (const [index, entry] of manifest.files.entries()) {
    const result = whenOptionFinding(manifest, entry.when, ['files', index, 'when']);
    if (result !== undefined) return result;
  }
  return undefined;
};

const RULES: readonly Rule[] = [
  demoOrInternal,
  reservedTargets,
  retiredTargets,
  noAllowRules,
  uniqueLists,
  noSelfReference,
  pluginTargets,
  oneTarget,
  blocksDeclared,
  jsonDeclared,
  gitignoreDeclared,
  whenOptions,
  declaredFilesFilled,
];

/** Returns the first cross-field rule a schema-valid manifest breaks, or undefined when it breaks none. */
export function manifestRuleFinding(manifest: ModuleManifest): Finding | undefined {
  for (const rule of RULES) {
    const result = rule(manifest);
    if (result !== undefined) return result;
  }
  return undefined;
}
