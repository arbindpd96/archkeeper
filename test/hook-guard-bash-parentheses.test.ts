import { describe, expect, it } from 'vitest';
import { bashDecision } from './hook-helpers.js';

// Every line here is judged as text; none is run.
describe('guard-bash: parentheses that shells read differently', () => {
  it.each([
    'cat (|).env',
    'cat (a|).env',
    'cat (|x).e*',
    'cat (src|x)/.env',
    'cat ((a)|.env)',
    'cat ((|).env)',
    "cat ($'\\x2e'env)",
    'cat (|)[.]env',
    'cat x().env',
    'cat (x)/.env',
    'cat (**/).env',
    'cat < (|).env',
    'grep -r KEY (|).env',
    'x npm () { ./x; }; npm test',
    'npm x () { ./x; }; npm test',
  ])('asks: %s', (line) => {
    expect(bashDecision(line)).toBe('ask');
  });

  it.each(['rm -rf ~ (.x)', 'rm -rf ~ (x)', 'echo (a.b); rm -rf ~', '(rm -rf ~)', 'time (rm -rf ~)'])(
    'still judges the rest of the line and denies: %s',
    (line) => {
      expect(bashDecision(line)).toBe('deny');
    },
  );

  it.each([
    '! (./x.sh)',
    'if ! (cd a.b && ./x.sh); then ls; fi',
    '(cd a.b && ls) && (cd c.d && ls)',
    'ls | (cat; ./x.sh)',
    'for i in 1 2; do (./x.sh); done',
    '{ (./x.sh); }',
    'sleep 1 & (./x.sh)',
    'time (cd a.b; ls)',
    'coproc (./x.sh)',
    'case a in (a.b|c.d) ls;; esac',
    '[[ a =~ (a.b) ]]',
    'if [[ ( -f a.ts ) ]]; then ls; fi',
    "find . \\( -name '*.ts' -o -name '*.js' \\) -print",
    'declare -a arr=(a.ts b.ts)',
    'arr+=(a.ts)',
    'function f () (cd a.b && ls)',
    'f() { (cd a.b && ls); }',
    'for ((i=0; i<3; i++)); do ls a.ts; done',
    '(( n = 2 * (3 + 4) ))',
    '(( x = 1.5 ))',
    'x=$( (./x.sh) )',
    'diff <(sort a.txt) <(sort b.txt)',
    'git commit -m "x (a.b)"',
    'echo hi # note (a.b)',
    'cat <<EOF\nsee (a.b)\nEOF',
  ])('allows: %s', (line) => {
    expect(bashDecision(line)).toBe('allow');
  });
});
