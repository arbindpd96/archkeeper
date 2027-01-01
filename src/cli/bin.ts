#!/usr/bin/env node
import { nodeVersionProblem } from './node-version.js';

const problem = nodeVersionProblem(process.versions.node);
if (problem !== undefined) {
  process.stderr.write(`${problem}\n`);
  process.exit(1);
}

// The dynamic import defers the program, and the node: built-ins it links, until the check passes.
// A static import would fail on an old Node.js before the check could say what is wrong.
const { main, outliveClosedPipes } = await import('./main.js');
outliveClosedPipes([process.stdout, process.stderr]);
process.exitCode = await main(process.argv.slice(2));
