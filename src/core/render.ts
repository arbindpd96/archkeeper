import { BRAND, type Brand } from './brand.js';
import { RenderError } from './errors.js';
import { failClosedScripts } from './fail-closed.js';
import { type KitModule, templatePath } from './loader.js';
import { GITIGNORE_FILE, ignoreLineProblem, MCP_FILE, type ModuleManifest } from './manifest-schema.js';
import { moduleOptions, type ResolvedOptions } from './options.js';
import { withoutOptedOut } from './opt-out.js';
import { relativePathProblem, targetPathProblem } from './paths.js';
import { withCheckRules } from './relaxed-rules.js';
import { hookScriptPath, type JsonPart, mcpPart, settingsPart, toJson } from './render-json.js';
import { collectEntries, type Draft, type RenderTree } from './render-tree.js';
import type { Stack } from './schema-parts.js';
import { importProblem } from './imports.js';
import { markerIn, markerStyle } from './markers.js';
import { findSecret } from './secrets.js';
import { reservedTarget } from './targets.js';
import { brandScope, renderTemplate, type TemplateScope, unsafeValue } from './template.js';
import { asLfText, quoted, UNPRINTABLE } from './text.js';
import { type When, whenMismatch } from './when.js';

/** What a render depends on besides the modules and the brand: the stack, option values and template values. */
export interface RenderContext {
  readonly stack: readonly Stack[];
  readonly options?: ResolvedOptions;
  /** The detected tools of the stacks in effect, one of which a file's `when.tools` needs; none when not given. */
  readonly tools?: readonly string[];
  /** Values templates read next to `brand.*`, such as detected commands; `brand` is always the brand's. */
  readonly values?: TemplateScope;
}

export type { RenderedEntry, RenderTree } from './render-tree.js';

type ManifestFile = ModuleManifest['files'][number];

interface ModuleRender {
  readonly kit: KitModule;
  readonly context: RenderContext;
  readonly scope: TemplateScope;
  readonly brand: Brand;
  /** The hook scripts registered with `onFailure: "block"`. */
  readonly failClosed: ReadonlySet<string>;
}

function source(kit: KitModule, path: string): string {
  const text = kit.sources.get(path);
  if (text === undefined) {
    throw new RenderError({
      file: kit.file,
      location: '',
      problem: `has no loaded source ${path}`,
      hint: 'load it with loadModule',
    });
  }
  return text;
}

function renderedPath(job: ModuleRender, file: ManifestFile, index: number): string {
  const location = `files[${String(index)}].to`;
  const path = renderTemplate(file.to, job.scope, `${job.kit.file} ${location}`);
  const problem = targetPathProblem(path);
  if (problem !== undefined) {
    throw new RenderError({
      file: job.kit.file,
      location,
      problem: `renders to "${path}", which ${problem}`,
      hint: 'fix the path or the brand value it uses',
    });
  }
  const reserved = file.strategy === 'json' ? undefined : reservedTarget(path, job.brand);
  if (reserved !== undefined) {
    throw new RenderError({
      file: job.kit.file,
      location,
      problem: `renders to "${path}", which ${reserved.problem}`,
      hint: reserved.hint,
    });
  }
  return path;
}

function template(job: ModuleRender, relative: string): string {
  const file = templatePath(job.kit.manifest.id, relative);
  return asLfText(renderTemplate(source(job.kit, file), job.scope, file));
}

// A template value can start with ! and a brand value can hold a newline, so each rendered line is checked again.
function ignoreLine(job: ModuleRender, line: string, index: number): string {
  const location = `gitignore[${String(index)}]`;
  const rendered = renderTemplate(line, job.scope, `${job.kit.file} ${location}`);
  const problem = ignoreLineProblem(rendered);
  if (problem === undefined) return rendered;
  throw new RenderError({
    file: job.kit.file,
    location,
    problem: `renders to ${quoted(rendered)}, which ${problem}`,
    hint: 'fix the template value it uses: a line renders to one pattern, never a comment, blank or ! negation',
  });
}

// Prettier puts a blank line between a Markdown block and the comment lines of its markers, so the kit writes one on
// each side: a user's `prettier --write .` then leaves every block as the kit wrote it, matching its lock base.
function paddedBody(path: string, body: string): string {
  return markerStyle(path) === 'html' && body.trim() !== '' ? `\n${body}\n` : body;
}

function blockDrafts(job: ModuleRender, file: ManifestFile, path: string): Draft[] {
  const { manifest } = job.kit;
  const drafts: Draft[] = manifest.blocks
    .filter((block) => block.file === file.to)
    .map((block) => ({
      path,
      strategy: 'blocks',
      module: manifest.id,
      blockId: block.id,
      content: paddedBody(path, template(job, block.template)),
    }));
  if (file.to === GITIGNORE_FILE && manifest.gitignore.length > 0) {
    const lines = manifest.gitignore.map((line, index) => ignoreLine(job, line, index));
    drafts.push({
      path,
      strategy: 'blocks',
      module: manifest.id,
      blockId: manifest.id,
      content: asLfText(lines.join('\n')),
    });
  }
  return drafts;
}

function jsonDraft(id: string, path: string, part: JsonPart): Draft {
  return { path, strategy: 'json', module: id, content: toJson(part.value), keys: part.keys };
}

function installedHookPath(job: ModuleRender, script: string): string {
  const path = hookScriptPath(script, job.brand);
  const problem = relativePathProblem(path);
  if (problem === undefined) return path;
  const index = job.kit.manifest.hooks.findIndex((hook) => hook.script === script);
  throw new RenderError({
    file: job.kit.file,
    location: `hooks[${String(index)}].script`,
    problem: `installs to "${path}", which ${problem}`,
    hint: 'fix the hookDir of the brand',
  });
}

function jsonDrafts(job: ModuleRender, file: ManifestFile, path: string): Draft[] {
  const { manifest } = job.kit;
  if (file.to === MCP_FILE) return [jsonDraft(manifest.id, path, mcpPart(manifest))];
  const unique = [...new Set(manifest.hooks.map((hook) => hook.script))];
  const scripts: Draft[] = unique.map((script) => ({
    path: installedHookPath(job, script),
    strategy: 'owned',
    module: manifest.id,
    content: asLfText(source(job.kit, script)),
  }));
  const settings = settingsPart(manifest, job.brand, job.failClosed);
  return settings.keys.length === 0 ? scripts : [jsonDraft(manifest.id, path, settings), ...scripts];
}

function fileDrafts(job: ModuleRender, file: ManifestFile, index: number): Draft[] {
  const path = renderedPath(job, file, index);
  const { id } = job.kit.manifest;
  switch (file.strategy) {
    case 'blocks':
      return blockDrafts(job, file, path);
    case 'json':
      return jsonDrafts(job, file, path);
    default:
      return [{ path, strategy: file.strategy, module: id, content: template(job, file.from) }];
  }
}

// The rules and hooks a project's optOut lists are left out, so the kit never writes them (ADR-0014).
function moduleDrafts(job: ModuleRender): Draft[] {
  const options = moduleOptions(job.context.options, job.kit.manifest);
  const { stack, tools = [] } = job.context;
  const holds = ({ when }: { when?: When }): boolean =>
    whenMismatch(when, stack, options, tools) === undefined;
  const kept = withoutOptedOut(job.kit.manifest, options);
  const manifest = { ...kept, blocks: kept.blocks.filter(holds) };
  const scoped = { ...job, kit: { ...job.kit, manifest } };
  return manifest.files.flatMap((file, index) => (holds(file) ? fileDrafts(scoped, file, index) : []));
}

// The schema keeps literal values out of env, headers and URL queries and refuses key-like text in URLs and stdio
// arguments; this catches a known token format anywhere else, such as a template (ADR-0007).
function refuseSecrets(tree: RenderTree): void {
  for (const [path, entries] of tree) {
    for (const { content, module } of entries) {
      const secret = findSecret(content);
      if (secret === undefined) continue;
      throw new RenderError({
        file: path,
        location: '',
        problem: `would get a likely ${secret.name} from ${module}, on line ${String(secret.line)} of its entry`,
        hint: 'reference the value as ${NAME} or use OAuth: the kit never writes a secret into a project',
      });
    }
  }
}

// Two values side by side, such as `x @` and `~/.ssh/id_rsa`, can form an import no single value holds.
function refuseImports(tree: RenderTree): void {
  for (const [path, entries] of tree) {
    if (!path.toLowerCase().endsWith('.md')) continue;
    for (const { content, module } of entries) {
      const problem = importProblem(content);
      if (problem === undefined) continue;
      throw new RenderError({
        file: path,
        location: '',
        problem: `${problem.replace(/^holds/, 'would get')} from ${module}`,
        hint: 'import only ordinary project files, such as AGENTS.md: Claude Code loads @ imports into every session',
      });
    }
  }
}

// A template can hold a marker itself, which would end its own block early when the file is parsed again.
function refuseMarkers(tree: RenderTree, brand: Brand): void {
  for (const [path, entries] of tree) {
    for (const { content, module, strategy } of entries) {
      const marker = strategy === 'blocks' ? markerIn(content, brand) : undefined;
      if (marker === undefined) continue;
      throw new RenderError({
        file: path,
        location: '',
        problem: `would get ${marker} from ${module}, which marks a managed block`,
        hint: 'remove the marker from the template: the kit writes the markers around each block itself',
      });
    }
  }
}

function checkValues(values: TemplateScope | undefined, brand: Brand): void {
  const unsafe = values === undefined ? undefined : unsafeValue(values, brand);
  if (unsafe === undefined) return;
  throw new RenderError({
    file: 'template values',
    location: unsafe.name,
    problem: unsafe.problem,
    hint: 'pass one line of text, or a list of such lines, with no block marker and no @ import of an outside or private file: a value fills its template as is',
  });
}

const MAX_OPTION_TEXT = 200;

// Hidden text, an HTML comment that hides what follows it, or a very long line: none belongs in an option a person
// reads in a file and Claude reads after them.
function optionTextProblem(text: string): string | undefined {
  if (new RegExp(`[${UNPRINTABLE}\\p{Default_Ignorable_Code_Point}]`, 'u').test(text)) {
    return 'holds a character no one can see';
  }
  if (text.includes('<!--')) return 'opens an HTML comment';
  return text.length > MAX_OPTION_TEXT ? `is longer than ${String(MAX_OPTION_TEXT)} characters` : undefined;
}

function checkOptionTexts(module: string, options: readonly (readonly [string, string])[]): void {
  for (const [name, text] of options) {
    const problem = optionTextProblem(text);
    if (problem === undefined) continue;
    const hint = `give options.${module}.${name} in the project config one short line of plain text`;
    throw new RenderError({ file: 'template values', location: `options.${name}`, problem, hint });
  }
}

// A template reads its own module's string options as `options.*`. A config can hold any text there, so each is
// checked like every other value, and more strictly.
function moduleScope(
  kit: KitModule,
  context: RenderContext,
  scope: TemplateScope,
  brand: Brand,
): TemplateScope {
  const strings = Object.entries(moduleOptions(context.options, kit.manifest)).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  if (strings.length === 0) return scope;
  const options = Object.fromEntries(strings);
  checkValues({ options }, brand);
  checkOptionTexts(kit.manifest.id, strings);
  return { ...scope, options };
}

/**
 * Renders modules into a virtual tree of project paths (#20). The same modules, context and brand give the same
 * bytes on every run and OS and in any module order: output is LF, sorted, and reads no clock, path or
 * environment. JSON is built from objects. A template value with a control character or a block marker, two
 * modules writing one owned path, block or JSON entry, a block that holds a marker, or output that holds a likely
 * secret throw RenderError.
 */
export function render(
  modules: readonly KitModule[],
  context: RenderContext,
  brand: Brand = BRAND,
): RenderTree {
  checkValues(context.values, brand);
  const scope: TemplateScope = { ...context.values, brand: brandScope(brand) };
  const manifests = modules.map((kit) => kit.manifest);
  const failClosed = failClosedScripts(manifests, context.options);
  const drafts = withCheckRules(modules, context.options, brand).flatMap((kit) =>
    moduleDrafts({ kit, context, scope: moduleScope(kit, context, scope, brand), brand, failClosed }),
  );
  const tree = collectEntries(drafts);
  refuseSecrets(tree);
  refuseImports(tree);
  refuseMarkers(tree, brand);
  return tree;
}
