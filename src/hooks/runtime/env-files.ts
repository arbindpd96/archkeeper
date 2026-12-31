const ENV_FILE = /^\.env(?:rc)?(?![a-z0-9_-])/i;
const ENV_TEMPLATE = /^\.env\.(?:example|sample|template)$/i;

/**
 * Tells whether a file name (no folders) is a secrets file such as `.env`, `.env.local`, `.envrc` or `.env~`; a
 * committed template such as `.env.example` holds no secrets.
 */
export function isEnvFileName(name: string): boolean {
  return ENV_FILE.test(name) && !ENV_TEMPLATE.test(name);
}
