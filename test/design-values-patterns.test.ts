import { describe, expect, it } from 'vitest';
import { FOUND, IGNORED } from '../src/hooks/runtime/design/written.js';

// The patterns as they stood in one piece, before they were put together from named parts.
const IGNORED_BEFORE =
  /\/\*[^]*?(?:\*\/|$)|<!--[^]*?(?:-->|$)|(?<![:\w"'(])\/\/[^\n]*|>[^<>{}=;]*(?=<)|,(?<=var\(\s{0,9}--[\w-]{1,99}\s{0,9},)(?:[^(){};]|\([^()]*\))*|(?<![\w&$@-])(?:@[\w-]+\s*:\s*\{[^{}]*\}|(?:--|\$|@)[\w-]+["']?\s*:(?:[^;{}\n()]*\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*[^;{}\n]*)/g;
const FOUND_BEFORE =
  /(?<![\w&#$.-]|\/(?=#))(?:#((?:[\da-f]{2}){3,4}|[\da-f]{3,4})(?![\w-])|(rgb|hsl)a?\(([^()]{1,99})\)|(\d{1,6}(?:\.\d{1,6})?|\.\d{1,6})(px|rem|ms|s)(?![\w%-])|font(?:-?family["']?\s{0,9}[:=]\s{0,9}|-\[)([^;,}\]\n]{1,200})\]?|([a-z][\w-]{0,50})(?:["']?\s{0,9}([:=])(?![=>])|(?<=-)(\[)))|[;}]/gi;

describe('the patterns for fixed design values', () => {
  it.each([
    ['what is ignored', IGNORED, IGNORED_BEFORE],
    ['what is found', FOUND, FOUND_BEFORE],
  ])('are the same put together from parts: %s', (_, pattern, before) => {
    expect(pattern.source).toBe(before.source);
    expect(pattern.flags).toBe(before.flags);
  });
});
