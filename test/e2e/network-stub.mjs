import childProcess from 'node:child_process';
import dgram from 'node:dgram';
import dns from 'node:dns';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';

// Loaded into every Node.js the e2e starts, through NODE_OPTIONS: it refuses the network and logs each attempt,
// each program started and that it was loaded at all, so an empty log cannot mean a stub that never ran.
const log = process.env.KIT_E2E_LOG;
if (log === undefined) throw new Error('network-stub: KIT_E2E_LOG must name the file to log to.');

const append = appendFileSync;
const record = (kind, what) => append(log, `${JSON.stringify({ kind, what })}\n`);

/** Replaces each named function of `owner` with one that logs the attempt and throws. */
function refuse(owner, label, names) {
  for (const name of names) {
    owner[name] = () => {
      record('network', `${label}.${name}`);
      throw new Error(`network-stub: refused ${label}.${name}`);
    };
  }
}

/** Logs the program each named function of `node:child_process` starts, then starts it. */
function watch(names) {
  for (const name of names) {
    const original = childProcess[name];
    childProcess[name] = function watched(program, ...rest) {
      record('program', [String(program), ...(Array.isArray(rest[0]) ? rest[0].map(String) : [])]);
      return original.call(this, program, ...rest);
    };
  }
}

const lookups = (owner) => Object.keys(owner).filter((name) => /^(?:lookup|resolve|reverse)/.test(name));

refuse(net.Socket.prototype, 'net.Socket', ['connect']);
refuse(dgram.Socket.prototype, 'dgram.Socket', ['bind', 'connect', 'send']);
refuse(dns, 'dns', lookups(dns));
refuse(dns.promises, 'dns.promises', lookups(dns.promises));
refuse(globalThis, 'globalThis', ['fetch', 'WebSocket', 'EventSource']);
watch(['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']);
syncBuiltinESMExports();
record('start', process.argv[1] ?? '');
