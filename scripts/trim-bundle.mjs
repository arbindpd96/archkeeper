const MARKED = /[\\/]node_modules[\\/]marked[\\/]lib[\\/]marked\.esm\.js$/;
const MARKED_HTML = 'class _Renderer {';
const MARKED_EXPORTS = 'export { _Hooks as Hooks,';
const LEXER_EXPORTS = 'export { _Lexer as Lexer, _Tokenizer as Tokenizer };\n';

/**
 * Leaves out the half of marked that turns tokens into HTML, which the kit never does.
 * Tree-shaking keeps it, because marked sets up an instance of everything when it loads.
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

const LICENSE_COMMENT = /^\/\*![\s\S]*?\*\//gm;

/**
 * Keeps a license comment that a library repeats in each of its files only where it first stands.
 * Empty lines take the place of the others, so a source map of the bundle stays right.
 */
export function eachLicenseCommentOnce() {
  return {
    name: 'each-license-comment-once',
    renderChunk(code) {
      const seen = new Set();
      const once = code.replace(LICENSE_COMMENT, (comment) => {
        if (seen.has(comment)) return comment.replace(/[^\n]/g, '');
        seen.add(comment);
        return comment;
      });
      return once === code ? null : { code: once, map: null };
    },
  };
}

const CORE_SOURCE = /[\\/]src[\\/]core[\\/].*\.ts$/;
const DESCRIBING = new Set(['described', 'listOf']);

/** Lists the descriptions that `described` and `listOf` calls below a syntax node give as a plain string. */
function descriptionsIn(node) {
  if (typeof node !== 'object' || node === null) return [];
  const inside = Object.values(node).flatMap(descriptionsIn);
  if (node.type !== 'CallExpression' || !DESCRIBING.has(node.callee.name)) return inside;
  const text = node.arguments[1];
  return typeof text?.value === 'string' ? [...inside, text] : inside;
}

/**
 * Empties the descriptions of schema fields, which the CLI never shows. `npm run schema` reads them from the sources.
 * Blanks take their place, so a source map of the bundle stays right.
 */
export function noSchemaDescriptions() {
  return {
    name: 'no-schema-descriptions',
    transform: {
      filter: { id: CORE_SOURCE, code: /\b(?:described|listOf)\(/ },
      handler(code) {
        const emptied = descriptionsIn(this.parse(code, { lang: 'ts' })).reduce(
          (text, { start, end }) =>
            `${text.slice(0, start)}''${' '.repeat(end - start - 2)}${text.slice(end)}`,
          code,
        );
        return { code: emptied, map: null };
      },
    },
  };
}
