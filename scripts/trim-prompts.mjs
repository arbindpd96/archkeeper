import { sha256, withoutStretches } from './trim-bundle.mjs';

const PROMPTS = /[\\/]node_modules[\\/]@clack[\\/]core[\\/]dist[\\/]index\.mjs$/;
const PROMPTS_READ = 'f1d939476b5f55f8310bf6c43259a9b483cccaf07b3ea800d8fd6d7dcce5c823';
const PROMPTS_CHANGED =
  "@clack/core's dist/index.mjs has changed: read it again, then fix the cuts and its sha256 in scripts/trim-prompts.mjs";
const NO_VALIDATE = `        if (this.opts.validate) throw new Error('this build of @clack/core asks without validate');
`;
const PROMPTS_CUTS = [
  ['  messages: {', '};'],
  ['        if (this.opts.validate) {', '        this.state !== "error" && ', NO_VALIDATE],
];

/**
 * Leaves out of `@clack/core` the words of its date question and the check of an answer, which the kit never asks for.
 * Tree-shaking keeps both, because every question shares one table of settings and one class.
 */
export function onlyAskedPrompts() {
  return {
    name: 'only-asked-prompts',
    transform: {
      filter: { id: PROMPTS },
      handler(code) {
        const trimmed = withoutStretches(code, PROMPTS_CUTS);
        if (sha256(code) !== PROMPTS_READ || trimmed === undefined) this.error(PROMPTS_CHANGED);
        return { code: trimmed, map: null };
      },
    },
  };
}
