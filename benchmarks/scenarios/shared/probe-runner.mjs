import process from 'node:process';
import { pathToFileURL } from 'node:url';

const [marker, file, name, args] = process.argv.slice(2);
const module = await import(pathToFileURL(file).href);
const value = module[name](...JSON.parse(args));
process.stdout.write(`\n${marker}${JSON.stringify({ value })}\n`);
