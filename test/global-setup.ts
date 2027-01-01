import { build } from 'tsdown';
import { hookBuilds } from '../tsdown.config.mjs';

/**
 * Builds every hook bundle into dist/hooks/ before the tests run, as `npm run build` does.
 * The modules name their hooks by bundle, so no kit can be loaded from this repository without them (ADR-0015).
 */
export async function setup(): Promise<void> {
  for (const config of hookBuilds) {
    await build({ ...config, config: false, clean: false, logLevel: 'error' });
  }
}
