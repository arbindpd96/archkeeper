import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { pluginCommands } from '../src/core/skill-delivery.js';
import { REPO_ROOT } from './helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

it('takes the owner in the commands for the plugin from the repository in package.json', () => {
  const { repository } = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
    repository: { url: string };
  };
  const owner = /github\.com\/([^/]+)\//.exec(repository.url)?.[1];
  const [add] = pluginCommands(TEST_BRAND);
  expect(add).toBe(`claude plugin marketplace add ${String(owner)}/${TEST_BRAND.npmName}`);
});
