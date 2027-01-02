#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { exitWith } from './lib.mjs';
import './ts-resolve.mjs';

const { LANGUAGE_FILES } = await import('../src/core/language-files.ts');
const { checkListed, languagePath, loadLanguages } = await import('../src/core/languages.ts');

// The build takes the language files in as they are, so a mistake in one has to stop it here.
const root = path.resolve(import.meta.dirname, '..');
const ids = readdirSync(path.join(root, 'packs/languages')).filter((id) =>
  existsSync(path.join(root, languagePath(id))),
);
try {
  checkListed(
    loadLanguages(ids, (file) => readFileSync(path.join(root, file), 'utf8')),
    LANGUAGE_FILES,
  );
} catch (error) {
  exitWith(`check-languages: ${error.message}`, 1);
}
