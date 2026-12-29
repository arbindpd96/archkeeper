import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const { spawnSync } = childProcess;

// Loaded with --import before a script under test, so only the test's own time limit applies to what it starts.
childProcess.spawnSync = (command, args, options) =>
  spawnSync(command, args, { ...options, timeout: undefined });
syncBuiltinESMExports();
