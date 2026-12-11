/**
 * Settings of `mochaAdapter()`, which runs mutants with the project's Mocha.
 */
export interface MochaAdapterOptions {
  /**
   * Extra environment variables of the test processes.
   */
  env?: Record<string, string>

  /**
   * Test command as a `package.json` script has it, one Mocha call such as
   * `mocha --require ts-node/register 'test/**\/*.ts'`; it is parsed, never
   * run. Found in the test scripts of `package.json` when omitted.
   */
  command?: string
}
