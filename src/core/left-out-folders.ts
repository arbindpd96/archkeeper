/**
 * The dependency, build and cache folders that the Layout of the architecture map leaves out.
 * The text of `/update-map` names them too. They have a file of their own so that a hook can import them cheaply.
 */
export const LEFT_OUT_FOLDERS: ReadonlySet<string> = new Set([
  'node_modules',
  '.yarn',
  'bower_components',
  'jspm_packages',
  'vendor',
  'dist',
  'build',
  'out',
  'coverage',
  'target',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.turbo',
  '.cache',
]);
