import { describe, expect, it } from 'vitest';
import { bashVerdict } from './hook-helpers.js';

const UNCHECKED_VALUE = /variable or command output decides/;
const GITHUB_DELETE = /Deleting repositories, releases or other GitHub resources/;
const SECRETS_FILE = /touches a secrets file/;

describe('guard-bash asks when a variable or command output decides a gh call', () => {
  it.each([
    'O=-XDELETE; gh api repos/o/r $O',
    'O=-XDELETE; gh api repos/o/r "$O"',
    'gh api repos/o/r $(cat t)',
    'O=-XDELETE; gh api $O repos/o/r',
    'gh api -X $M repos/o/r',
    'gh api repos/$R',
  ])('%s', (command) => {
    const { decision, reason } = bashVerdict(command);
    expect(decision).toBe('ask');
    expect(reason).toMatch(UNCHECKED_VALUE);
  });
});

describe('guard-bash denies a spelled-out DELETE whatever else a variable decides', () => {
  it.each([
    'gh api -X DELETE repos/o/r $A',
    'gh api repos/o/r -XDELETE "$A"',
    'gh api --method DELETE repos/o/r/git/refs/heads/x $(cat t)',
    'gh api -X DELETE repos/o/r --input $F',
    'gh api repos/o/r --method=DELETE --input "$F"',
    'gh api -X DELETE repos/o/r --hostname "$H"',
    'gh api repos/o/r -X delete --cache $T',
    'gh api -X DELETE repos/$R',
    'gh api -X DELETE $A repos/o/r',
    'gh api -X $M -X DELETE repos/o/r',
  ])('%s', (command) => {
    const { decision, reason } = bashVerdict(command);
    expect(decision).toBe('deny');
    expect(reason).toMatch(GITHUB_DELETE);
  });
});

describe('guard-bash asks when a variable is set to a secrets file', () => {
  it.each([
    'F=.env; cat $F',
    'F=.env; cat "$F"',
    'F=.env; cat < $F',
    'export F=.env; cat $F',
    'for f in .env; do cat $f; done',
    'cat $D/.env',
  ])('%s', (command) => {
    const { decision, reason } = bashVerdict(command);
    expect(decision).toBe('ask');
    expect(reason).toMatch(SECRETS_FILE);
  });
});

describe('guard-bash allows ordinary variables', () => {
  it.each([
    'ENV_FILE=.env npm test',
    'F=.env.example; cat $F',
    'gh api repos/o/r --jq "$Q"',
    'gh api repos/o/r/issues -f title="$T"',
    'gh pr view $N',
  ])('%s', (command) => {
    expect(bashVerdict(command).decision).toBe('allow');
  });
});
