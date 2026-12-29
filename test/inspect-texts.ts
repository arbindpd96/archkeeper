import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './helpers.js';

interface Made {
  text?: { before: string; repeat: string; times: number; between: string; after: string };
}

interface Recipe {
  files?: Record<string, string[]>;
  made?: Record<string, Made>;
}

/** A value in the shape of a token, made at run time so that the repository holds none. */
export const TOKEN = `ghp_${'a1B2'.repeat(9)}`;

/** The text of one file of a recipe in `test/fixtures/inspect/`, without building the project. */
export function recipeText(name: string, file: string): string {
  const source = readFileSync(path.join(REPO_ROOT, 'test/fixtures/inspect', `${name}.json`), 'utf8');
  const { files = {}, made = {} } = JSON.parse(source) as Recipe;
  const lines = files[file];
  if (lines !== undefined) return `${lines.join('\n')}\n`.replaceAll('{{token}}', TOKEN);
  const text = made[file]?.text;
  if (text === undefined) throw new Error(`The recipe ${name} holds no text for ${file}.`);
  return text.before + Array(text.times).fill(text.repeat).join(text.between) + text.after;
}
