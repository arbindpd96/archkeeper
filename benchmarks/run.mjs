#!/usr/bin/env node
import process from 'node:process';
import '../scripts/ts-resolve.mjs';

const { main } = await import('./harness/cli.ts');
process.exitCode = main(process.argv.slice(2), {
  env: process.env,
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
});
