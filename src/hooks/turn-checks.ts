import { launch, open } from './runtime/launch.js';
import { turn } from './runtime/turn/turn.js';

// Loaded at once, unlike the other hooks' logic, which keeps the bundle smaller. A bundle that fails to load exits 1 and so lets
// Claude go on, as this hook's failure policy does (ADR-0015). With --supervise the bundle is the supervisor of a test
// run, which runtime/stop/supervise.ts starts by itself.
if (process.argv[2] !== '--supervise') {
  process.exitCode = await launch('turn-checks', open, () => Promise.resolve(turn));
}
