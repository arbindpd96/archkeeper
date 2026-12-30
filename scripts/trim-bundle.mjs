const MARKED = /[\\/]node_modules[\\/]marked[\\/]lib[\\/]marked\.esm\.js$/;
const MARKED_HTML = 'class _Renderer {';
const MARKED_EXPORTS = 'export { _Hooks as Hooks,';
const LEXER_EXPORTS = 'export { _Lexer as Lexer, _Tokenizer as Tokenizer };\n';

/**
 * Leaves out the half of marked that turns tokens into HTML. The kit only lexes, but marked's one file sets up an
 * instance of everything when it loads, so tree-shaking keeps it all.
 */
export function onlyMarkedLexer() {
  return {
    name: 'only-marked-lexer',
    transform: {
      filter: { id: MARKED },
      handler(code) {
        const start = code.indexOf(MARKED_HTML);
        if (start === -1 || code.indexOf(MARKED_EXPORTS) < start) {
          this.error('marked is laid out differently now: read it again and fix scripts/trim-bundle.mjs');
        }
        return { code: code.slice(0, start) + LEXER_EXPORTS, map: null };
      },
    },
  };
}
