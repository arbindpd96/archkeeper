// These run whatever follows them, through a shell or after installing it over the network (ADR-0015, ADR-0018).
const SHELLS = 'bash sh zsh dash ksh fish csh tcsh cmd powershell pwsh';
const WRAPPERS = 'env xargs sudo doas nohup timeout nice exec';
// pnpx is `pnpm dlx`, which fetches a package and runs it. yarnpkg is yarn by another name. `pixi run` and `uv run`
// update the project's environment before they start a task.
const RUNNERS =
  'npm npx pnpm pnpx yarn yarnpkg bun bunx deno corepack uv uvx pip pip3 pipx poetry pipenv pdm hatch rye pixi';
const CONDA = 'conda mamba micromamba';
// The first three install packages into environments of their own. make and just run their recipes through a shell.
const TASK_RUNNERS = 'tox nox pre-commit make just';
const REFUSED = new Set(`${SHELLS} ${WRAPPERS} ${RUNNERS} ${CONDA} ${TASK_RUNNERS}`.split(' '));

/** Whether a program, named without `.exe`, is a shell, a wrapper or a runner, which no hook ever starts (ADR-0015). */
export function isRefusedProgram(name: string): boolean {
  return REFUSED.has(name.toLowerCase());
}
