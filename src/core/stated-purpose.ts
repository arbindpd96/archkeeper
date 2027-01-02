import type { Brand } from './brand.js';
import { measuredAsPrettier, writable } from './markdown-table.js';
import { PACKAGE_JSON, packageManifest, PYPROJECT, tomlTable } from './project-manifests.js';
import { type ProjectView, recordOf } from './stack-profile.js';
import { compareText, withoutBom } from './text.js';

const MANIFESTS = [PACKAGE_JSON, 'Cargo.toml', PYPROJECT, 'pom.xml'];
const CSPROJ = '.csproj';
const MAX_PURPOSE = 80;
// Enough of a description to find a secret that the cut would split, and little enough to check fast.
const MAX_CHECKED = 2000;
// What `uv init` writes, which describes nothing.
const PLACEHOLDER = 'Add your description here';
const PLAIN_MARKS: readonly (readonly [RegExp, string])[] = [
  [/[\u2018\u2019]/g, "'"],
  [/[\u201c\u201d]/g, '"'],
  [/[\u2010-\u2015]/g, '-'],
  [/\u2026/g, '...'],
];
const DRAWS_NOTHING = /\p{Default_Ignorable_Code_Point}/u;
// Pointed Hebrew puts up to three marks on a letter; more than that only hides text.
const PILED_ACCENTS = /\p{M}{4}/u;
const XML_ENTITIES: Readonly<Record<string, string>> = {
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
  '&amp;': '&',
};

/** What a package says about itself, as a line can quote it, and the manifest that says so. */
export interface StatedPurpose {
  readonly text: string;
  readonly manifest: string;
}

function tomlDescription(text: string): unknown {
  const document = tomlTable(text);
  const poetry = recordOf(recordOf(document?.tool)?.poetry);
  const tables = [recordOf(document?.package), recordOf(document?.project), poetry];
  return tables.find((table) => typeof table?.description === 'string')?.description;
}

// Cut at each opener, so that many unclosed comments cost no more than one.
function withoutXmlComments(text: string): string {
  const [first = '', ...rest] = text.split('<!--');
  const after = rest.map((part) => (part.includes('-->') ? part.slice(part.indexOf('-->') + 3) : ''));
  return [first, ...after].join('');
}

function xmlDescription(text: string): string | undefined {
  const inner = /<description>([^<]*)<\/description>/i.exec(withoutXmlComments(text))?.[1];
  return inner?.replace(/&(?:lt|gt|quot|apos|amp);/g, (entity) => XML_ENTITIES[entity] ?? entity);
}

function descriptionIn(manifest: string, text: string): unknown {
  if (manifest.endsWith(PACKAGE_JSON)) return packageManifest(text)?.description;
  return manifest.endsWith('.toml') ? tomlDescription(withoutBom(text)) : xmlDescription(text);
}

function cutAtWord(text: string): string {
  if (text.length <= MAX_PURPOSE) return text;
  const end = text.lastIndexOf(' ', MAX_PURPOSE - 1);
  return end <= 0 ? '' : `${text.slice(0, end)}…`;
}

// The whole text is checked before the cut, since half a secret looks like none.
function quotable(description: unknown, brand: Brand): string | undefined {
  if (typeof description !== 'string') return undefined;
  // Blanks go first: behind many of them, the limit itself could split a secret near the start.
  const start = description.replace(/\s+/g, ' ').trim().slice(0, MAX_CHECKED);
  const plain = PLAIN_MARKS.reduce((text, [mark, ascii]) => text.replace(mark, ascii), start);
  const cut = cutAtWord(plain);
  if (DRAWS_NOTHING.test(cut) || PILED_ACCENTS.test(cut)) return undefined;
  if (cut === '' || plain === PLACEHOLDER || !measuredAsPrettier(cut.replace(/…$/, ''))) return undefined;
  return writable([], plain, brand) && writable([cut], `\`${cut}\``, brand) ? cut : undefined;
}

/** The tracked manifests that can describe a package, in the order of their paths. */
export function describingManifests(tracked: readonly string[]): string[] {
  const isManifest = (file: string): boolean =>
    file.endsWith(CSPROJ) || MANIFESTS.includes(file.slice(file.lastIndexOf('/') + 1));
  return tracked.filter(isManifest).sort(compareText);
}

// A folder can hold many .csproj files; the first stands for them, so a run reads few files.
function manifestsIn(folder: string, manifests: readonly string[]): string[] {
  const named = MANIFESTS.map((name) => `${folder}${name}`).filter((file) => manifests.includes(file));
  const project = manifests.find(
    (file) => file.endsWith(CSPROJ) && file.slice(0, file.lastIndexOf('/') + 1) === folder,
  );
  return project === undefined ? named : [...named, project];
}

/**
 * The description in the first manifest of a folder that holds one: a line of at most 80 characters, cut at a word.
 * The folder is `''` for the root, else it ends with a slash. The text belongs in a code span, never in bare text.
 * A text that could break the line, hide something or hold a secret is left out.
 */
export function statedPurpose(
  folder: string,
  manifests: readonly string[],
  view: ProjectView,
  brand: Brand,
): StatedPurpose | undefined {
  for (const manifest of manifestsIn(folder, manifests)) {
    const text = quotable(descriptionIn(manifest, view.read(manifest) ?? ''), brand);
    if (text !== undefined) return { text, manifest };
  }
  return undefined;
}
