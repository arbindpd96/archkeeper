import { describe, expect, it } from 'vitest';
import { withValue } from '../src/core/json-set.js';

describe('withValue', () => {
  it.each([
    [
      'replaces a value where it stands',
      '{\n  "a": 1E+400, "b": [ 1 ],\n  "c": 1.10\n}\n',
      ['b'],
      '{\n  "a": 1E+400, "b": [\n    2\n  ],\n  "c": 1.10\n}\n',
    ],
    [
      'adds a missing key after the last one, whose line stays',
      '{\n  "a": { "x": 1.10,   "y": -0 }\n}\n',
      ['b'],
      '{\n  "a": { "x": 1.10,   "y": -0 },\n  "b": [\n    2\n  ]\n}\n',
    ],
    [
      'adds the objects that lead to it, in tabs and CRLF',
      '{\r\n\t"a": 1\r\n}',
      ['b', 'c'],
      '{\r\n\t"a": 1,\r\n\t"b": {\r\n\t\t"c": [\r\n\t\t\t2\r\n\t\t]\r\n\t}\r\n}',
    ],
    [
      'fills an empty object',
      '{\n  "a": { }\n}',
      ['a', 'b'],
      '{\n  "a": {\n    "b": [\n      2\n    ]\n  }\n}',
    ],
  ])('%s', (_what, text, path, expected) => {
    expect(withValue(text, path, [2])).toBe(expected);
  });
});
