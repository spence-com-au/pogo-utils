/**
 * What a CLI script offers, read the way its tests check it: the flags of its `parseArgs` call and its `HONOURED` table
 * off the source, and the flags its usage offers each command off a `help` run. `pnpm inventory` and `pnpm battle` lay
 * both out alike, as literals at the top level of a script a test cannot import without running it, so one reader
 * serves both and a layout change that breaks it is fixed once.
 */

/**
 * The `options` block of the script's own `parseArgs` call, its flag names, and every top-level entry of it counted
 * without reading a name. Matched as the block first and its keys second rather than as whole option lines, a pattern
 * wanting `{ type:` on the key's own line stopping at the first option `prettier` has wrapped.
 *
 * The count is the guard. A check inspecting its own source fails *open*: a flag that drops out of `flags` is one the
 * comparisons against it then agree about. So a key written in a form the name pattern does not read makes `flags` and
 * `entries` disagree. A line opening with `}` is a wrapped option's own close rather than an entry of its own.
 *
 * `honoured` is which flags the script says each command acts on, read off its `HONOURED` table. Its key pattern names
 * no command, so a command a test has never heard of is read rather than skipped, which naming them would fail open on.
 */
export function cliSource(source: string) {
  const options = /\n {2}options: \{\n([\s\S]*?)\n {2}\},\n/.exec(source)?.[1] ?? '';
  const table = /\nconst HONOURED[^=]*= \{\n([\s\S]*?)\n\};\n/.exec(source)?.[1] ?? '';

  return {
    options,
    flags: [...options.matchAll(/^ {4}'([a-z-]+)':/gm)].map(([, flag]) => flag as string),
    entries: options.split('\n').filter((line) => /^ {4}[^\s}]/.test(line)).length,
    table,
    honoured: new Map(
      [...table.matchAll(/^ {2}([a-z-]+): \[([\s\S]*?)\],$/gm)].map(([, command, list]) => [
        command as string,
        new Set([...(list ?? '').matchAll(/'([a-z-]+)'/g)].map(([, flag]) => flag as string)),
      ]),
    ),
  };
}

/**
 * The flags the usage offers each command, out of one `help` run of `pnpm <tool>`. Split on the command lines rather
 * than read whole, which is what makes a comparison per command rather than a flat set, which would pass a flag offered
 * on one command's line alone while another honoured it.
 *
 * A command's own lines are indented past it; one at the margin or two in is the shared options or the prose beneath
 * them, and the flags it names are not an offer to the last command listed.
 */
export function offered(help: string, tool: string): Map<string, Set<string>> {
  return new Map(
    help
      .split(new RegExp(`^ {2}pnpm ${tool} `, 'm'))
      .slice(1)
      .map((chunk) => {
        const lines = chunk.split('\n').filter((line, i) => i === 0 || !/^ {0,2}\S/.test(line));

        return [
          /^([a-z]+)/.exec(chunk)?.[1] ?? '',
          new Set([...lines.join('\n').matchAll(/--([a-z-]+)/g)].map(([, flag]) => flag as string)),
        ];
      }),
  );
}
