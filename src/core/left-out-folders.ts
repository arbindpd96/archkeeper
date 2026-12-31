/**
 * The folder names the map's Layout leaves out at either level, besides the state folder: dependency, build and cache
 * folders, which `/update-map` tells Claude to leave out too. In a file of its own, so a hook can import it cheaply.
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
