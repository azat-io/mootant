/**
 * A variable a command sets, as written.
 */
export interface Assignment {
  /**
   * Where the script sets it: `export`ed before the command, before the command
   * name, after `cross-env`, or given to another command, as after `env`.
   */
  place: 'temporary' | 'cross-env' | 'exported' | 'given'

  /**
   * Its value as written, with what the shell keeps marked.
   */
  written: string

  /**
   * Number of the `export` that sets it, from 0 in the order of the script; the
   * command itself comes after every one.
   */
  command: number

  /**
   * Its name.
   */
  name: string
}
