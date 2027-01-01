import { registerHooks } from 'node:module';

// Importing this file lets plain Node.js run src/ without a build.
// The sources import `./x.js`, as TypeScript wants it, but Node.js finds the `.ts` file only by its real name.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('.') || !specifier.endsWith('.js')) return nextResolve(specifier, context);
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
      return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
    }
  },
});
