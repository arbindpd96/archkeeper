import { designValues } from '../src/hooks/runtime/design/design-values.js';
import type { Answer } from '../src/hooks/runtime/io.js';
import { tempDir, writeFiles } from './helpers.js';
import { HOME, injectedContext } from './hook-helpers.js';

/** Where a project keeps its design tokens. */
export const TOKEN_FILE = 'docs/design/design.tokens.json';

/** A colour token in sRGB, each component from 0 to 1. */
export const srgb = (...components: number[]): object => ({ $value: { colorSpace: 'srgb', components } });

/** A size token in px. */
export const px = (value: number): object => ({ $value: { value, unit: 'px' } });

/** A small design system with a token of each kind the hook knows, and some it gives no hint for. */
export const DESIGN = {
  color: {
    $type: 'color',
    brand: { primary: srgb(0.2314, 0.5098, 0.9647) },
    danger: srgb(0.8627, 0.149, 0.149),
    violet: { $value: { colorSpace: 'hsl', components: [262, 83, 58] } },
    black: srgb(0, 0, 0),
    white: srgb(1, 1, 1),
    clear: { $value: { colorSpace: 'srgb', components: [0.2, 0.4, 0.6], alpha: 0 } },
  },
  space: { $type: 'dimension', md: px(12), lg: px(20), xl: px(28), line: px(1), none: px(0) },
  time: { $type: 'duration', fast: { $value: { value: 150, unit: 'ms' } } },
  font: { $type: 'fontFamily', body: { $value: ['Inter', 'sans-serif'] }, plain: { $value: 'sans-serif' } },
};

/** A project with only a token file, given as text or as what its JSON holds. */
export function projectWith(design: unknown = DESIGN): string {
  const dir = tempDir();
  writeFiles(dir, { [TOKEN_FILE]: typeof design === 'string' ? design : JSON.stringify(design) });
  return dir;
}

/** Runs the hook on a tool call. */
export const answer = (dir: string, input: object, response?: object): Answer =>
  designValues.answer(
    { payload: { cwd: dir, tool_input: input, tool_response: response } },
    { projectDir: dir, home: HOME },
  );

/** Writes a file as Claude's Write tool does, a new one unless told otherwise, then runs the hook on it. */
export function write(
  dir: string,
  file: string,
  content: string,
  response: object = { type: 'create' },
): Answer {
  writeFiles(dir, { [file]: content });
  return answer(dir, { file_path: file, content }, response);
}

/** The lines of an answer that each name a value. */
export const hintsIn = (result: Answer): string[] =>
  injectedContext(result)
    .split('\n')
    .filter((line) => line.startsWith('- '));

/** Whether the hook said nothing at all. */
export const isQuiet = (result: Answer): boolean =>
  result.kind === 'done' && result.output === undefined && result.note === undefined;
