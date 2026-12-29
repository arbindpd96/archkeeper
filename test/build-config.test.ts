import { describe, expect, it } from 'vitest';
import builds from '../tsdown.config.mjs';

describe('the builds', () => {
  it('drop JSDoc and keep comments marked as legal in every bundle, unminified', () => {
    const all = [builds].flat();
    expect(all.length).toBeGreaterThan(1);
    for (const build of all) {
      expect(build).toMatchObject({
        outputOptions: { comments: { legal: true, annotation: true, jsdoc: false } },
      });
      expect(build).not.toHaveProperty('minify');
    }
  });
});
