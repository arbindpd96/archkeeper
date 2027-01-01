import { workerData } from 'node:worker_threads';
import { importsInText } from './markdown-imports.mjs';

// importsOf in markdown-imports.mjs starts this thread for its deeper stack, and waits on `signal` for each reply.
const { port, signal } = workerData;

function reply(text) {
  try {
    return { imports: importsInText(text) };
  } catch (error) {
    return { error: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
  }
}

port.on('message', (text) => {
  try {
    port.postMessage(reply(text));
  } finally {
    Atomics.store(signal, 0, 1);
    Atomics.notify(signal, 0);
  }
});
