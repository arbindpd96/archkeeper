import { PYPROJECT, tomlTable } from './project-manifests.js';
import { runPrefix } from './python-groups.js';
import type { Commands } from './runner-files.js';
import { type ProjectView, type PythonManager, recordOf } from './stack-profile.js';

const RUFF_FILES = ['ruff.toml', '.ruff.toml'];
const PRE_COMMIT = '.pre-commit-config.yaml';
/** The files besides pyproject.toml that say which formatter a Python project uses. */
export const FORMATTER_FILES: readonly string[] = [...RUFF_FILES, PRE_COMMIT];
const RUFF_FORMAT_HOOK = /^[ \t]*-[ \t]*id:[ \t]*["']?ruff-format\b/m;

type Table = Readonly<Record<string, unknown>> | undefined;

// Hatch's mark for a root that holds no code of its own: a build there gives an empty package.
function isEmptyRoot(project: Table): boolean {
  const path = ['tool', 'hatch', 'build', 'targets', 'wheel'];
  const wheel = path.reduce<Table>((table, key) => recordOf(table?.[key]), project);
  return wheel?.['bypass-selection'] === true;
}

/** Whether maturin builds the project: a Python package whose inside is Rust, or a Rust program packed for Python. */
export function isBuiltByMaturin(view: ProjectView): boolean {
  const project = tomlTable(view.read(PYPROJECT) ?? '');
  return recordOf(project?.['build-system'])?.['build-backend'] === 'maturin';
}

function builds(manager: PythonManager | null, project: Table): boolean {
  if (manager !== 'uv' && manager !== 'poetry') return false;
  return project?.['build-system'] !== undefined && !isEmptyRoot(project);
}

function ruffFormats(view: ProjectView, project: Table): boolean {
  const ruff = recordOf(recordOf(project?.tool)?.ruff);
  const configs = RUFF_FILES.map((file) => tomlTable(view.read(file) ?? ''));
  return (
    [ruff, ...configs].some((config) => config?.format !== undefined) ||
    RUFF_FORMAT_HOOK.test(view.read(PRE_COMMIT) ?? '')
  );
}

/**
 * The Python commands to name: what detection found, and a build where pyproject.toml has a build system.
 * Black can be there for something else, so ruff goes first where the project says that ruff formats.
 */
export function pythonCommands(
  view: ProjectView,
  manager: PythonManager | null,
  detected: Commands,
): { readonly own: Commands; readonly later: Commands } {
  const project = tomlTable(view.read(PYPROJECT) ?? '');
  const isBlack = detected.format?.endsWith('black .') === true;
  const ruff = isBlack && ruffFormats(view, project) ? runPrefix(manager, project, 'ruff') : undefined;
  return {
    own: ruff === undefined ? detected : { ...detected, format: `${ruff}ruff format .` },
    later: builds(manager, project) ? { build: `${String(manager)} build` } : {},
  };
}
