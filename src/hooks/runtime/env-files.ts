const ENV_FILE = /^\.env(?:rc)?(?![a-z0-9_-])/i;
const ENV_TEMPLATE = /^\.env\.(?:example|sample|template)$/i;

/**
 * Whether a file name, without its folders, is a secrets file such as `.env`, `.env.local`, `.envrc` or `.env~`.
 * A committed template such as `.env.example` holds no secrets, so it is none.
 */
export function isEnvFileName(name: string): boolean {
  return ENV_FILE.test(name) && !ENV_TEMPLATE.test(name);
}
