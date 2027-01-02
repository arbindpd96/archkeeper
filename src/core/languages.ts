import type * as z from 'zod/mini';
import type { LanguageFile } from './language-files.js';
import { languageSchema } from './language-schema.js';
import { fail, readJson, type ReadKitFile, validate } from './loader.js';
import { KEBAB_ID } from './schema-parts.js';
import { compareText } from './text.js';

/** A language file with the name of its folder. */
export interface KnownLanguage extends Readonly<z.output<typeof languageSchema>> {
  readonly id: string;
}

const LANGUAGE_SCHEMA = 'languageSchema in src/core/language-schema.ts';
const LIST = 'LANGUAGE_FILES in src/core/language-files.ts';

/** The package-relative path of a language's file. */
export function languagePath(id: string): string {
  return `packs/languages/${id}/language.json`;
}

function checkFormatter(file: string, { formatter, sources }: KnownLanguage): void {
  if (formatter === undefined) {
    if (sources.formatter === undefined) return;
    fail(file, { location: 'sources.formatter', problem: 'has no formatter', hint: 'leave it out' });
  }
  if (formatter.needs.length > 0 || sources.formatter !== undefined) return;
  const hint = 'name a file that a project with it has, or the page that says every project uses it';
  fail(file, { location: 'formatter.needs', problem: 'is empty without a source', hint });
}

function loadLanguage(id: string, read: ReadKitFile): KnownLanguage {
  const file = languagePath(id);
  if (!KEBAB_ID.test(id)) {
    const hint = 'use lowercase letters, digits and single hyphens';
    fail(file, { location: '', problem: 'stands in a folder that is not kebab-case', hint });
  }
  const language = { id, ...validate(languageSchema, readJson(file, read), file, LANGUAGE_SCHEMA) };
  checkFormatter(file, language);
  const { endWith, startWith, folders } = language.tests;
  if (endWith === undefined && startWith === undefined && folders === undefined) {
    const hint = 'give endWith, startWith or folders';
    fail(file, { location: 'tests', problem: 'does not say how test files are named', hint });
  }
  return language;
}

// Two formatters on one file would undo each other's work at each edit.
function checkEndings(languages: readonly KnownLanguage[]): void {
  const taken = new Map<string, string>();
  for (const { id, formatter } of languages) {
    for (const ending of formatter?.takes ?? []) {
      const other = taken.get(ending);
      if (other !== undefined) {
        const problem = `has ${ending}, as ${languagePath(other)} has`;
        fail(languagePath(id), { location: 'formatter.takes', problem, hint: 'give each ending once' });
      }
      taken.set(ending, id);
    }
  }
}

/** Loads the languages with these ids, in the order of their ids; the first problem throws ManifestError. */
export function loadLanguages(ids: readonly string[], read: ReadKitFile): KnownLanguage[] {
  const languages = [...ids].sort(compareText).map((id) => loadLanguage(id, read));
  checkEndings(languages);
  return languages;
}

/** Refuses a language whose file the kit would leave out, since `listed` is what the build takes in. */
export function checkListed(
  languages: readonly KnownLanguage[],
  listed: Readonly<Record<string, LanguageFile>>,
): void {
  for (const { id } of languages) {
    if (Object.hasOwn(listed, id)) continue;
    fail(languagePath(id), { location: '', problem: `is not in ${LIST}`, hint: 'import it there' });
  }
}
