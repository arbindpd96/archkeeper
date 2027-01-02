import go from '../../packs/languages/go/language.json' with { type: 'json' };

/** A program that formats one file in place, for the edit hook. */
export interface LanguageFormatter {
  /** Its bare name, which is looked up on PATH alone. */
  readonly program: string;
  /** Its options, before the file. */
  readonly arguments: readonly string[];
  /** The endings of the files it takes, such as `.go`. */
  readonly takes: readonly string[];
  /** Files of which the root must hold one; empty where every project of the language uses this formatter. */
  readonly needs: readonly string[];
}

/** How a language's tests look, for the line about weaker tests; `languageSchema` says what each field means. */
export interface LanguageTests {
  readonly endWith: readonly string[];
  readonly start: readonly string[];
  readonly skip: readonly string[];
}

/** What `packs/languages/<id>/language.json` says, as `languageSchema` checks it. */
export interface LanguageFile {
  readonly name: string;
  /** Files in the root, each of which proves the language. */
  readonly foundBy: readonly string[];
  readonly formatter?: LanguageFormatter;
  readonly tests: LanguageTests;
}

/**
 * The language files by id. They are read when the kit is built, so a mistake in one never reaches a project.
 * The hooks bundle this list too, so it imports nothing else.
 */
export const LANGUAGE_FILES: Readonly<Record<string, LanguageFile>> = { go };

/** The formatters of the languages that the files in a project's root prove, such as gofmt beside a go.mod. */
export function languageFormatters(rootFiles: readonly string[]): string[] {
  const has = (file: string): boolean => rootFiles.includes(file);
  const found = Object.values(LANGUAGE_FILES).flatMap(({ foundBy, formatter }) => {
    if (formatter === undefined || !foundBy.some(has)) return [];
    return formatter.needs.length === 0 || formatter.needs.some(has) ? [formatter.program] : [];
  });
  return [...new Set(found)];
}

/** Whether a tool's name is that of a formatter in a language file. */
export function isLanguageFormatter(name: string): boolean {
  return Object.values(LANGUAGE_FILES).some(({ formatter }) => formatter?.program === name);
}
