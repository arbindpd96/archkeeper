import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planImport } from '../src/core/tokens/import.js';
import { readTokens } from '../src/core/tokens/read.js';
import { IMPORT_RULES } from '../src/core/tokens/rules.js';
import { REPO_ROOT } from './helpers.js';

/** Real exports of design tools, one `<tool>*.json` each; there is none until the owner supplies one (ADR-0022). */
const EXPORTS = path.join(REPO_ROOT, 'test/fixtures/tokens');
const exports = existsSync(EXPORTS)
  ? readdirSync(EXPORTS).map((file) => [file, readFileSync(path.join(EXPORTS, file), 'utf8')] as const)
  : [];

describe('the import rules', () => {
  it('each apply to a real export, and leave a value that passes the check', () => {
    for (const rule of IMPORT_RULES) {
      const rewritten = exports.flatMap(([, text]) => {
        const plan = planImport(undefined, text, [rule]);
        if (!plan.ok) return [];
        const read = readTokens(plan.text);
        const passed = new Set(read.ok ? read.tokens.map((token) => token.path) : []);
        return plan.rewritten.map((names) => passed.has(names.join('.')));
      });
      expect(rewritten.length, `${rule.form}: no export in ${EXPORTS} holds it`).toBeGreaterThan(0);
      expect(rewritten, rule.form).not.toContain(false);
    }
  });

  it('are none without a real export', () => {
    expect(IMPORT_RULES.length === 0 || exports.length > 0).toBe(true);
  });
});
