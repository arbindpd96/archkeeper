import { writeFileSync } from 'node:fs';
import path from 'node:path';
import made from './fixtures/plugin-commands/made-by-0.3.2.json' with { type: 'json' };
import { fixtureCopy, writeFiles } from './helpers.js';

const BASE64 = 'base64:';

/** Whether the old project offered the plugin to the whole team. */
export type Way = 'offered' | 'notOffered';

/** A project as 0.3.2 left it with the commands from the plugin; its own code made the files of the fixture. */
export function oldProject(way: Way): string {
  const { dir } = fixtureCopy('ts-app');
  const files: Record<string, string> = { ...made.offered, ...(way === 'offered' ? {} : made.notOffered) };
  writeFiles(dir, files);
  for (const [file, text] of Object.entries(files)) {
    if (!text.startsWith(BASE64)) continue;
    writeFileSync(path.join(dir, file), Buffer.from(text.slice(BASE64.length), 'base64'));
  }
  return dir;
}
