/**
 * Sends what this process writes to standard output to standard error as it
 * comes, such as what a configuration, a plugin or a global setup prints while
 * a command works, until the returned function puts standard output back.
 * Writes that skip `process.stdout.write`, such as `fs.writeSync(1, text)` or a
 * child process that shares standard output, still reach it.
 *
 * @returns Function that puts standard output back.
 */
export function redirectStdout(): () => void {
  let { stdout, stderr } = process
  let { write: original } = stdout

  /**
   * Hands a write to standard error with its chunk, encoding and callback.
   *
   * @param parameters - Arguments of the write.
   * @returns True, so that no caller waits for a drain of standard output.
   */
  function write(...parameters: unknown[]): boolean {
    Reflect.apply(stderr.write, stderr, parameters)
    return true
  }

  Reflect.set(stdout, 'write', write)
  return () => {
    Reflect.set(stdout, 'write', original)
  }
}
