import process from 'node:process';
import { pathToFileURL } from 'node:url';

const [file, name, args] = process.argv.slice(2);
const module = await import(pathToFileURL(file).href);
process.stdout.write(JSON.stringify({ value: module[name](...JSON.parse(args)) }));
