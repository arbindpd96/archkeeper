import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { markdownHeadings } from '../src/core/markdown-headings.ts';

// A Markdown or HTML link to a page under docs/, with or without an anchor; no `..`, so it stays under docs/.
const DOCS_PAGE = /(?:\]\(|href=")(docs\/(?:[\w-]+\/)*[\w-]+\.md)(?:#[\w-]*)?[)"]/g;

/** Reads the module manifests under `modules`, each as `{ id, file, manifest }` or `{ id, file, error }`. */
function readManifests(modules) {
  if (!existsSync(modules)) return [];
  return readdirSync(modules, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(modules, entry.name, 'module.json')))
    .map((entry) => entry.name)
    .sort()
    .map((id) => {
      const file = path.join(modules, id, 'module.json');
      try {
        return { id, file, manifest: JSON.parse(readFileSync(file, 'utf8')) };
      } catch (error) {
        return { id, file, error: error.message };
      }
    });
}

/** Returns the lines of the README section under the heading `title`, or undefined when there is none. */
function sectionOf(readme, title) {
  const lines = readme.split('\n');
  const headings = markdownHeadings(lines);
  const at = headings.findIndex((heading) => heading.title === title);
  if (at === -1) return undefined;
  const { line, level } = headings[at];
  const end = headings.slice(at + 1).find((heading) => heading.level <= level);
  return lines.slice(line + 1, end?.line).join('\n');
}

/** Lists where a demo may be shown: the README, then the pages under docs/ it links to, which keep it short. */
function demoPages(readme) {
  if (!existsSync(readme)) return [];
  const links = [...readFileSync(readme, 'utf8').matchAll(DOCS_PAGE)].map((match) => match[1]);
  const pages = [...new Set(links)].map((page) => path.join(path.dirname(readme), page));
  return [readme, ...pages.filter((page) => existsSync(page))];
}

/** Lists what a declared demo is missing: its tape, its GIF, or a section that shows the GIF. */
function demoProblems(subject, demo, options) {
  const where = `${subject} demo "${demo.tape}"`;
  const problems = [];
  if (!existsSync(path.join(options.tapes, `${demo.tape}.tape`))) {
    problems.push(`${where} has no tape at ${path.join(options.tapes, `${demo.tape}.tape`)}.`);
  }
  if (!existsSync(path.join(options.gifs, `${demo.tape}.gif`))) {
    problems.push(
      `${where} has no GIF at ${path.join(options.gifs, `${demo.tape}.gif`)}; commit the rendered GIF.`,
    );
  }
  const sections = demoPages(options.readme).map((file) =>
    sectionOf(readFileSync(file, 'utf8'), demo.section),
  );
  const found = sections.filter((section) => section !== undefined);
  const anywhere = `${options.readme}, or in a page under docs/ that it links to`;
  if (found.length === 0) {
    problems.push(`${where} needs a "${demo.section}" heading in ${anywhere}.`);
  } else if (!found.some((section) => section.includes(`${demo.tape}.gif`))) {
    problems.push(`${where}: no "${demo.section}" section shows ${demo.tape}.gif, in ${anywhere}.`);
  }
  return problems;
}

/** Holds one module or command to the rule: exactly one of `demo: {tape, section}` or `internal: true`. */
function declarationProblems(kind, name, { demo, internal }, options) {
  const subject = `${kind} ${name}`;
  if (demo === undefined && internal !== true) {
    return [`${subject} declares neither demo nor internal: true; a user-facing ${kind} needs a demo.`];
  }
  if (demo !== undefined && internal !== undefined) return [`${subject} declares both demo and internal.`];
  if (demo === undefined) return [];
  if (typeof demo.tape !== 'string' || typeof demo.section !== 'string') {
    return [
      `${subject} demo needs a tape and a README or docs/ section, as {"tape": "...", "section": "..."}.`,
    ];
  }
  return demoProblems(subject, demo, options);
}

/**
 * Applies the #18 rule to every module: declare exactly one of `demo: {tape, section}` or `internal: true`,
 * and a demo needs its tape, its committed GIF and a section that shows it, in the README or a linked docs/ page.
 */
export function moduleDemoProblems(options) {
  return readManifests(options.modules).flatMap(({ id, file, manifest, error }) => {
    if (error !== undefined) return [`${file} is not valid JSON (${error}).`];
    return declarationProblems('module', id, manifest, options);
  });
}

/** Applies the same rule to every command in the CLI's command registry (#26), which `commands` lists. */
export function commandDemoProblems(commands, options) {
  if (!Array.isArray(commands)) {
    return [`${options.commands} exports no COMMANDS list; the CLI registry must list every command.`];
  }
  return commands.flatMap((command) => declarationProblems('command', command.name, command, options));
}
