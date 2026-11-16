/**
 * Every dashboard Codex argv builder puts its prompt last. Move that one value
 * to stdin before launch, after fencing, so Windows never serializes it into
 * CreateProcess's limited command line. Other runtimes keep their own contract.
 */
export function prepareHarnessCliInput(cliId, args) {
  if (cliId !== 'codex') return { args, input: undefined };
  const exec = args.indexOf('exec');
  const prompt = args.at(-1);
  if (exec < 0 || exec === args.length - 1 || typeof prompt !== 'string') {
    throw new Error('Codex requires an exec command followed by a prompt.');
  }
  if (prompt === '-') return { args, input: undefined };
  return { args: [...args.slice(0, -1), '-'], input: prompt };
}

/** A CLI can exit before consuming stdin. Handle EPIPE on the input channel;
 * callers already handle process errors and exit codes on the child itself. */
export function finishHarnessCliInput(child, input) {
  child.stdin?.on('error', () => {});
  child.stdin?.end(input);
}
