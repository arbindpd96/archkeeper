import * as z from 'zod/mini';
import './ts-resolve.mjs';

const { agentProblems } = await import('../src/core/agent-rules.ts');
const { skillProblems } = await import('../src/core/skill-rules.ts');

/** The plugin's folder in the repository, which the marketplace file points at (ADR-0016). */
export const PLUGIN_FOLDER = 'plugin';
/** The plugin's manifest. */
export const PLUGIN_FILE = `${PLUGIN_FOLDER}/.claude-plugin/plugin.json`;
/** The marketplace file at the repository root. */
export const MARKETPLACE_FILE = '.claude-plugin/marketplace.json';
/** The plugin's own README, which says what it runs, sends and fetches. */
export const README_FILE = `${PLUGIN_FOLDER}/README.md`;
/** The icon as the manifest names it, from the plugin's folder: Anthropic's directory shows it in the listing. */
export const ICON_PATH = './.claude-plugin/icon.png';
/** The plugin's icon, where Claude Code's check for Anthropic's directory looks for it. */
export const ICON_FILE = `${PLUGIN_FOLDER}/.claude-plugin/icon.png`;

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_PREFIXES = ['claude-', 'anthropic-', 'anthropics-', 'cc-plugin-'];
const RESERVED_NAMES = new Set(['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods']);
const NAME = String.raw`[a-z0-9]+(?:-[a-z0-9]+)*`;
const SKILL = new RegExp(`^${PLUGIN_FOLDER}/skills/${NAME}/SKILL\\.md$`);
const AGENT = new RegExp(`^${PLUGIN_FOLDER}/agents/${NAME}\\.md$`);

/** Lists why `claude plugin validate --strict` would refuse a plugin name (reference §4.1). */
export function pluginNameProblems(name) {
  const normalized = name.toLowerCase().replace(/[\s._-]+/g, '-');
  const problems = [];
  if (!KEBAB_CASE.test(name)) problems.push('not kebab-case');
  if (RESERVED_PREFIXES.some((prefix) => normalized.startsWith(prefix))) problems.push('reserved prefix');
  if (RESERVED_NAMES.has(normalized)) problems.push('reserved name');
  if (/(?:^|-)official-(?:claude|anthropic)|(?:claude|anthropic)-official(?:-|$)/.test(normalized)) {
    problems.push('"official" next to claude or anthropic');
  }
  const word = /(?:^|-)(claude|anthropics?)(?:-|$)/.exec(normalized)?.[1];
  if (word !== undefined) problems.push(`"${word}" as a whole word`);
  return problems;
}

const text = z.string().check(z.minLength(1));
// Claude Code names no limit, but projects report that claude.ai refuses a plugin with a longer description.
const MAX_DESCRIPTION = 500;
const description = text.check(
  z.maxLength(MAX_DESCRIPTION, `longer than ${String(MAX_DESCRIPTION)} characters`),
);
const author = z.strictObject({ name: text });

// Strict, so a field such as hooks or mcpServers fails: the plugin carries only skills and agents (ADR-0016).
const plugin = z.strictObject({
  name: text,
  displayName: text,
  version: z.string().check(z.regex(/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/)),
  description,
  author,
  homepage: z.url(),
  repository: z.url(),
  license: text,
  keywords: z.array(text),
  icon: z.literal(ICON_PATH),
});
const marketplace = z.strictObject({
  name: text,
  owner: author,
  description: text,
  plugins: z
    .array(z.strictObject({ name: text, source: z.literal(`./${PLUGIN_FOLDER}`), description }))
    .check(z.length(1)),
});

/** Reads one JSON file of a build against its schema, giving its data or what is wrong with it. */
function checkedJson(files, file, schema) {
  const content = files.get(file);
  if (content === undefined) return { problems: [`${file} is missing`] };
  try {
    const result = schema.safeParse(JSON.parse(content));
    if (result.success) return { data: result.data, problems: [] };
    const problems = result.error.issues.map(
      ({ path, message, keys }) =>
        `${file} ${path.join('.')}: ${message}${keys ? ` (${keys.join(', ')})` : ''}`,
    );
    return { problems };
  } catch (error) {
    return { problems: [`${file} is not valid JSON: ${error.message}`] };
  }
}

const PLAIN_FILES = new Set([PLUGIN_FILE, MARKETPLACE_FILE, README_FILE, ICON_FILE]);

/** Lists the rules a file breaks: it is a manifest, the README or the icon, or a skill or an agent within ADR-0015's rules. */
function fileProblems([file, content]) {
  if (PLAIN_FILES.has(file)) return [];
  if (SKILL.test(file)) return skillProblems(content).map((problem) => `${file}: ${problem}`);
  if (AGENT.test(file)) return agentProblems(content).map((problem) => `${file}: ${problem}`);
  return [
    `${file} is no skill, agent, manifest, README or icon, the only files the plugin carries (ADR-0016)`,
  ];
}

/**
 * Lists what is wrong with a built plugin and its marketplace file, given as texts by path (ADR-0016).
 * It stands in for `claude plugin validate --strict` where Claude Code cannot be installed.
 */
export function pluginProblems(files) {
  const manifest = checkedJson(files, PLUGIN_FILE, plugin);
  const market = checkedJson(files, MARKETPLACE_FILE, marketplace);
  const names = [
    [PLUGIN_FILE, manifest.data?.name],
    [MARKETPLACE_FILE, market.data?.name],
  ];
  const listed = market.data?.plugins[0]?.name;
  return [
    ...manifest.problems,
    ...market.problems,
    ...(files.has(ICON_FILE) ? [] : [`${ICON_FILE} is missing`]),
    ...names.flatMap(([file, name]) =>
      name === undefined
        ? []
        : pluginNameProblems(name).map((problem) => `${file} name "${name}": ${problem}`),
    ),
    ...(manifest.data && market.data && listed !== manifest.data.name
      ? [`${MARKETPLACE_FILE} lists "${listed}", but the plugin is named "${manifest.data.name}"`]
      : []),
    ...[...files].flatMap(fileProblems),
  ];
}
