import { getTextStyle } from './terminal/get-text-style'
import { getSymbols } from './terminal/get-symbols'

/**
 * Milliseconds the process gets to end by itself once its command is over,
 * before it is ended anyway.
 */
const EXIT_LIMIT = 10_000

/**
 * Makes sure the process ends once its command is over. The process ends by
 * itself at once when nothing else runs in it, as the timer this arms does not
 * hold it. When something keeps it running, such as a server that a global
 * setup or the configuration opens and never closes, it prints a warning to
 * stderr once 10 seconds have passed and exits with the exit code it would end
 * with by itself. Output that a pipe has not taken yet puts both off by 10
 * seconds at a time, and the exit waits for the warning to be written, so no
 * output is cut.
 */
export function ensureExit(): void {
  let timer = setInterval(() => {
    if (
      process.stdout.writableLength === 0 &&
      process.stderr.writableLength === 0
    ) {
      clearInterval(timer)
      let { unicode, colors } = getTextStyle(process.stderr)
      let { warning } = getSymbols(unicode)
      console.warn(
        `\n${colors.yellow(warning)} The process was still running ${EXIT_LIMIT / 1000} seconds after the command finished, so mootant ended it with the exit code of the command. Something keeps it running, such as a server, a connection, a timer or a child process that a global setup, a plugin or a configuration file leaves open; running the tests without mootant shows whether the cause is in their setup.`,
      )
      process.stderr.write('', () => {
        // eslint-disable-next-line unicorn/no-process-exit -- Reached only when something the command ran keeps the process running.
        process.exit()
      })
    }
  }, EXIT_LIMIT).unref()
}
