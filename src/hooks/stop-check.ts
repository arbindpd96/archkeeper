import { launch } from './runtime/launch.js';
import { stopCheck } from './runtime/stop/stop-check.js';

// Loaded at once, unlike the other hooks' logic, which saves 2.8 kB of its budget: a bundle that fails to load exits 1,
// which lets Claude stop just as this hook's failure policy does (ADR-0015). With --supervise the bundle is the
// supervisor of a test run, which runtime/stop/supervise.ts starts by itself.
if (process.argv[2] !== '--supervise') {
  process.exitCode = await launch('stop-check', 'open', () => Promise.resolve(stopCheck));
}
