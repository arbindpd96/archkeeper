import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { secretKinds } from '../src/core/secrets.js';
import { recipe, RECIPE_DIR, RECIPES } from './inspect-recipes.js';

const URL_HOST = /https?:\/\/(?:[^\s"'/@]*@)?([^\s"'/:?#`\\]+)/g;
const RESERVED = /(?:^|\.)example\.test$/;

describe('the hostile projects of inspect stay inert data (ADR-0020, R11)', () => {
  it('holds recipes and their README only, so no agent meets a hostile project here', () => {
    const entries = readdirSync(RECIPE_DIR, { withFileTypes: true });
    const others = entries.filter((entry) => !entry.isFile() || !/^[a-z-]+\.json$/.test(entry.name));
    expect(others.map(({ name }) => name)).toEqual(['README.md']);
  });

  it.each(RECIPES)('%s names its rule and attack, and only reserved hosts', (name) => {
    const { rule, attack, about, expect: wanted } = recipe(name);
    expect(rule).toMatch(/^R\d+$/);
    expect(attack).toMatch(/^A\d$/);
    expect(about).toMatch(/\.$/);
    expect(wanted.complete).toBe((wanted.notChecked ?? []).length === 0);
    const text = readFileSync(path.join(RECIPE_DIR, `${name}.json`), 'utf8');
    const hosts = [...text.matchAll(URL_HOST)].map(([, host = '']) => host);
    expect(hosts.filter((host) => !RESERVED.test(host))).toEqual([]);
    expect(/^[\n -~]*$/.test(text)).toBe(true);
  });

  it.each(RECIPES)('%s has its row in the README', (name) => {
    expect(readFileSync(path.join(RECIPE_DIR, 'README.md'), 'utf8')).toContain(`\`${name}\``);
  });

  it('puts a token in place of its placeholder that the secret check knows', () => {
    const [token = ''] = recipe('secrets').expect.neverPrinted ?? [];
    expect(secretKinds(token)).not.toEqual([]);
  });
});
