import { readFileSync } from 'node:fs';
import path from 'node:path';

export function readIn(folder: string, name: string): string {
  return readFileSync(path.join(folder, name), 'utf8');
}
