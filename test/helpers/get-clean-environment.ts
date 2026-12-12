/**
 * Environment of this process without the variables Vitest sets for its own
 * workers, so a child process starts like one run from a terminal.
 *
 * @returns Environment variables for the child process.
 */
export function getCleanEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => !name.startsWith('VITEST') && name !== 'TEST',
    ),
  )
}
