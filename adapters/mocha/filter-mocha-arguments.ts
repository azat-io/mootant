/**
 * Appends to Mocha's arguments, those of a test command or those that
 * `bin/mocha.js` hands the child it spawns, the flags every unit runs with:
 * `--no-parallel`, `--no-bail` and mootant's reporter, then `--timeout=0` when
 * Mocha's timeouts are off, before a `--` that the arguments keep, so that they
 * stay flags. They come after the command's own flags, and a flag of the
 * command line beats the rc file, `package.json` and `MOCHA_OPTIONS`, and the
 * last of a flag given twice wins. Every other argument stays as written.
 *
 * @param given - Mocha's arguments of the command, or of the child.
 * @param input - Mootant's reporter, and whether Mocha's timeouts stay on.
 * @param input.reporter - Absolute path of mootant's reporter file.
 * @param input.timeouts - Whether Mocha's timeouts stay on.
 * @returns The arguments Mocha runs each unit with.
 */
export function filterMochaArguments(
  given: readonly string[],
  input: { timeouts: boolean; reporter: string },
): string[] {
  let end = given.indexOf('--')
  let flags = [
    '--no-parallel',
    '--no-bail',
    '--reporter',
    input.reporter,
    ...(input.timeouts ? [] : ['--timeout=0']),
  ]
  return end === -1 ?
      [...given, ...flags]
    : [...given.slice(0, end), ...flags, ...given.slice(end)]
}
