import { findNodeAtLocation, type Node, parseTree } from 'jsonc-parser';
import { PROJECT_SETTINGS } from '../import-blocks.js';
import { toLf } from '../text.js';
import { linesAt } from '../token-places.js';
import { isPrivatePath } from './import-target.js';
import type { MemoryView } from './view.js';

/** A settings file of the project, read only for whether it holds a key: its values are never shown. */
export interface ProjectSettings {
  readonly file: string;
  /** False when it could not be read or parsed, so that a key it does not give may still be there. */
  readonly readable: boolean;
  /** The line of a key that holds something, or undefined when it is not there. */
  readonly lineOf: (...key: readonly string[]) => number | undefined;
}

/** A JSON file's text with LF line ends and no byte-order mark, or undefined when doctor may not or cannot read it. */
export function textOf(view: MemoryView, file: string): string | undefined {
  const real = view.real(file);
  if (real.kind !== 'file' || (real.path !== file && isPrivatePath(real.path))) return undefined;
  const text = view.read(file);
  return text === undefined ? undefined : toLf(text).replace(/^\ufeff/, '');
}

/**
 * A JSON text as Claude Code reads its settings, comments allowed. The parser calls itself for each nested value, so
 * a file nested deep enough overflows the stack, and gives undefined.
 */
export function treeOf(text: string): Node | undefined {
  try {
    return parseTree(text, [], { allowTrailingComma: true });
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

/** Reads the project's shared and personal settings files that are there, comments allowed. */
export function projectSettings(view: MemoryView): ProjectSettings[] {
  return PROJECT_SETTINGS.filter((file) => view.real(file).kind !== 'missing').map((file) => {
    const text = textOf(view, file);
    const tree = text === undefined ? undefined : treeOf(text);
    return {
      file,
      readable: tree !== undefined || text?.trim() === '',
      lineOf: (...key) => {
        const value = tree && findNodeAtLocation(tree, [...key]);
        if (value?.parent === undefined || value.children?.length === 0) return undefined;
        return linesAt(text ?? '', [value.parent.offset])[0];
      },
    };
  });
}
