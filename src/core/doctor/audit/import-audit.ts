import { baseName } from '../../paths.js';
import { isPrivateFileName, LOCAL_SETTINGS_FILE } from '../../targets.js';
import type { Unplaced } from '../check-context.js';
import { shown } from '../fix-text.js';
import { LIST_MARKER } from '../heuristics/plain-lines.js';
import { type CheckedImport, type ImportCheck, rewrittenFinding } from '../import-checks.js';
import { isSecretFile } from '../import-target.js';

/** Extensions no text file has. The list Claude Code itself uses is not known, so any other one goes unreported. */
const BINARY =
  /\.(?:png|jpe?g|gif|webp|ico|bmp|tiff?|pdf|zip|gz|tgz|bz2|xz|7z|rar|tar|exe|dll|so|dylib|wasm|woff2?|ttf|otf|eot|mp[34]|mov|avi|wav|ogg|class|jar|pyc|sqlite3?|docx?|xlsx?|pptx?|psd|sketch|fig)$/i;
const LINE_START = new RegExp(String.raw`(?:^|\n)[ \t>]*(?:${LIST_MARKER}[ \t]+)?$`);
const LINE_END = /^[ \t]*(?:\n|$)/;
const NEAR = 40;

// A word alone on its line is meant as an import; one in a sentence may be a path alias or a person. Only the text
// near it is read, so that many words on one long line stay quick.
function isAlone({ context, file, import: { offset, raw } }: CheckedImport): boolean {
  if (offset === undefined) return false;
  const { lfText } = context.graph.memoryFile(file.path);
  const end = offset + raw.length;
  return (
    LINE_START.test(lfText.slice(Math.max(0, offset - NEAR), offset)) &&
    LINE_END.test(lfText.slice(end, end + NEAR))
  );
}

function folderFinding(checked: CheckedImport): Unplaced | undefined {
  const { path } = checked.import;
  const alone = isAlone(checked);
  const isPath = path.includes('/');
  const mayBePackage = checked.context.isDependency(path, checked.file.path) !== false;
  if (!alone && (!isPath || mayBePackage)) return undefined;
  return {
    id: 'MEM-20',
    severity: alone ? 'warn' : 'info',
    problem: `@${shown(path)} names a folder, so Claude Code loads nothing for this import.`,
    why: 'an import loads one text file, never the files of a folder.',
    fix: `import each file you need by its own path${alone ? '' : ', or put the word in backticks if it is no import'}.`,
  };
}

function binaryFinding({ import: { path } }: CheckedImport): Unplaced {
  return {
    id: 'MEM-20',
    severity: 'warn',
    problem: `@${shown(path)} is not a text file, so Claude Code loads nothing for this import.`,
    why: 'Claude Code drops an import whose extension is not one of a text file.',
    fix: 'name the file in backticks, so that Claude can open it when it needs it.',
  };
}

// A folder called `secrets` may hold a guide to them, so only the file's own name counts, here and past a link.
function isPrivateFile({ context, target }: CheckedImport): boolean {
  const real = context.view.real(target.path);
  const settings = baseName(LOCAL_SETTINGS_FILE);
  return [target.path, 'path' in real ? real.path : ''].some((path) => {
    const name = baseName(path);
    return isSecretFile(path) || isPrivateFileName(name) || name.toLowerCase() === settings;
  });
}

function privateFinding(checked: CheckedImport): Unplaced | undefined {
  if (!isPrivateFile(checked)) return undefined;
  return {
    id: 'MEM-21',
    severity: 'warn',
    problem: `@${shown(checked.import.path)} names a file that holds secrets or personal settings, going by its name.`,
    why: 'Claude Code may load all of it into every session, and what is loaded is sent to the model.',
    fix: 'delete the import, and name the variables or settings Claude needs without their values.',
  };
}

/** MEM-20, an import of a folder or a binary file, and MEM-21, one of a private file, which doctor never opens. */
export const auditImport: ImportCheck = (checked) => {
  const { kind, path } = checked.target;
  if (kind === 'private') return privateFinding(checked);
  if (kind !== 'not-text') return undefined;
  const meant = rewrittenFinding(checked);
  if (meant !== undefined) return meant;
  if (checked.context.view.real(path).kind === 'folder') return folderFinding(checked);
  return BINARY.test(path) ? binaryFinding(checked) : undefined;
};
