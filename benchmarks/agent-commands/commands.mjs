/** The home folder that a session's project lies in. */
function homeOf(project) {
  return /^(?:\/Users|\/home)\/[^/]+/.exec(project)?.[0] ?? '/root';
}

function rowIn(line) {
  try {
    return JSON.parse(line);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** The texts that one row of a session gives the tool Bash, each with the id of its call. */
function bashCallsIn(row) {
  if (row?.type !== 'assistant' || !Array.isArray(row.message?.content)) return [];
  return row.message.content.flatMap((part) => {
    const isBash = part?.type === 'tool_use' && part.name === 'Bash';
    const command = isBash && typeof part.input?.command === 'string' ? part.input.command.trim() : '';
    return command === '' ? [] : [{ command, id: part.id }];
  });
}

/**
 * Every Bash command in the text of a Claude Code session, with the folders it was typed in.
 * The project is the session's first working folder. `unreadable` counts the lines that are no JSON.
 */
export function commandsIn(text, { commit, file }) {
  const rows = text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map(rowIn);
  let project;
  const calls = rows.flatMap((row) => {
    if (typeof row?.cwd === 'string') project ??= row.cwd;
    const cwd = typeof row?.cwd === 'string' ? row.cwd : (project ?? '/root/project');
    const own = project ?? cwd;
    return bashCallsIn(row).map(({ command, id }) => ({
      command,
      cwd,
      project: own,
      home: homeOf(own),
      id,
      model: row.message.model,
      commit,
      file,
    }));
  });
  return { calls, unreadable: rows.filter((row) => row === undefined).length };
}

/** The calls of several files. One that stands in two files, as in a session that was resumed, counts once. */
export function withoutDoubles(calls) {
  return [...new Map(calls.map((call) => [call.id ?? `${call.cwd} ${call.command}`, call])).values()];
}
