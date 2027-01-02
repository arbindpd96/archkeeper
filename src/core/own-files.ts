import { agentPath, type CodingAgent, type OwnFile, ownFileOf } from './agents.js';
import { isRecord, parseJson } from './json.js';
import { type Catalog, fail, manifestPath, type ReadKitFile, templatePath } from './loader.js';
import { foldedPath } from './paths.js';

/** The module that writes the agents' own files, beside AGENTS.md. */
const BASE = 'base';
/** The block every own file gets. A lock names it, so a new name would orphan what users have. */
const BLOCK = 'agents-import';

interface Writer extends OwnFile {
  readonly agent: CodingAgent;
  readonly template: string;
}

function writersOf(agents: readonly CodingAgent[]): Writer[] {
  return agents.flatMap((agent) => {
    const own = ownFileOf(agent);
    return own === undefined ? [] : [{ ...own, agent, template: `${agent.id}-import.md` }];
  });
}

function optionOf({ agent, file }: Writer): object {
  const description = `Write a ${file} that imports AGENTS.md, which ${agent.name} does not read by default. setup --agents sets it.`;
  return { type: 'boolean', default: false, description };
}

function refuse({ id }: CodingAgent, problem: string): never {
  const hint = 'give the agent file another name; a file with another name needs a change in the code';
  fail(agentPath(id), { location: 'rules', problem, hint });
}

// An object keeps one value for each name, so two options of one name must be found before they are in it.
function checkOptions(writers: readonly Writer[], baseOptions: object): void {
  const taken = new Map(Object.keys(baseOptions).map((option) => [option, `the module ${BASE}`]));
  for (const { agent, option } of writers) {
    const owner = taken.get(option);
    if (owner !== undefined) refuse(agent, `would have the option ${option}, which ${owner} has`);
    taken.set(option, agentPath(agent.id));
  }
}

// A manifest that is not as expected stays as it is, so that the loader says what is wrong with it.
function manifestWith(text: string, writers: readonly Writer[]): string {
  const parsed = parseJson(text);
  if (!parsed.ok || !isRecord(parsed.value)) return text;
  const { files, blocks, options } = parsed.value;
  if (!Array.isArray(files) || !Array.isArray(blocks)) return text;
  const baseOptions = isRecord(options) ? options : {};
  checkOptions(writers, baseOptions);
  return JSON.stringify({
    ...parsed.value,
    files: [
      ...(files as unknown[]),
      ...writers.map(({ file, option }) => ({
        to: file,
        strategy: 'blocks',
        target: 'project',
        when: { options: { [option]: true } },
      })),
    ],
    blocks: [
      ...(blocks as unknown[]),
      ...writers.map(({ file, template }) => ({ file, id: BLOCK, template })),
    ],
    options: {
      ...baseOptions,
      ...Object.fromEntries(writers.map((writer) => [writer.option, optionOf(writer)])),
    },
  });
}

/**
 * Reads the kit as if the module `base` named each agent's own file and had its template on disk.
 * So the loader checks these entries like every other one.
 */
export function withOwnFiles(read: ReadKitFile, agents: readonly CodingAgent[]): ReadKitFile {
  const writers = writersOf(agents);
  const templates = new Map(writers.map(({ template, line }) => [templatePath(BASE, template), `${line}\n`]));
  return (file) => {
    const text = templates.get(file) ?? read(file);
    return file === manifestPath(BASE) && text !== undefined ? manifestWith(text, writers) : text;
  };
}

/** Refuses an agent whose own file or option a module has too, whether that module is on or not. */
export function checkOwnFiles({ modules, agents }: Catalog): void {
  const manifests = [...modules.values()].map(({ manifest }) => manifest);
  const targets = manifests.flatMap(({ files }) => files.map(({ to }) => foldedPath(to)));
  const options = manifests.flatMap((manifest) => Object.keys(manifest.options));
  const isTwice = (list: readonly string[], one: string): boolean =>
    list.indexOf(one) !== list.lastIndexOf(one);
  for (const { agent, file, option } of writersOf(agents)) {
    if (isTwice(targets, foldedPath(file))) refuse(agent, `would write ${file}, which a module writes`);
    if (isTwice(options, option)) refuse(agent, `would have the option ${option}, which a module has`);
  }
}
