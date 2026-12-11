import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'

import type { MochaAdapterOptions } from '../../adapters/mocha/types/mocha-adapter-options'
import type { AdapterSession } from '../../types/adapter/adapter-session'
import type { SwitchedFile } from '../../types/adapter/switched-file'
import type { Diagnostic } from '../../types/mutant/diagnostic'

import { createMochaProject } from './create-mocha-project'
import { mochaAdapter } from '../../adapters/mocha/index'

/**
 * Variables that must not reach a fixture's Mocha (`clearVariables`).
 */
const CLEARED_VARIABLES =
  /^(?:CI|FORCE_COLOR|MOCHA_OPTIONS|NODE_OPTIONS|NODE_PATH|TEST)$|^VITEST/u

/**
 * What a test file of the Mocha adapter uses to copy fixtures and start
 * sessions in a test, and to clean up after it.
 */
interface MochaScope {
  /**
   * Starts a real session on a project, closing it after the test.
   *
   * @param root - Root of the project.
   * @param options - Options of the adapter.
   * @returns The session, its work directory, the files it reads, what it
   *   wrote, and the units that ended.
   */
  start(root: string, options?: MochaAdapterOptions): Promise<StartedSession>

  /**
   * Copies a fixture for the current test.
   *
   * @param name - Directory of the fixture under `test/fixtures/mocha`.
   * @param major - Major version of Mocha the copy gets.
   * @returns Root of the copy.
   */
  createProject(name: string, major?: 10 | 11 | 12): Promise<string>

  /**
   * Makes a warning of the adapter.
   *
   * @param message - Its message.
   * @returns The diagnostic.
   */
  warn(message: string): Diagnostic

  /**
   * Closes the sessions of the current test and removes its directories.
   */
  cleanUp(): Promise<void>

  /**
   * Clears the variables that must not reach a fixture's Mocha and turns its
   * colors off.
   */
  clearVariables(): void

  /**
   * Directories of the current test, removed after it.
   */
  directories: string[]
}

/**
 * A real session on a project, started by `start`.
 */
interface StartedSession {
  /**
   * What the session wrote, with the test file it wrote it for.
   */
  output: { file: string | null; text: string }[]

  /**
   * Adapter session the test drives.
   */
  session: AdapterSession

  /**
   * Number of units that ended.
   */
  ends: { count: number }

  /**
   * Work directory of the session, removed after the test.
   */
  workDirectory: string

  /**
   * Files the session reads.
   */
  files: SwitchedFile[]
}

/**
 * Creates what a test file of the Mocha adapter shares between its tests: the
 * copies of fixtures and the sessions of the current test, and their cleanup.
 * The test file mocks `getPreloadPath` to give the preload it built, which the
 * sessions of `start` then run.
 *
 * @returns Functions and lists of the current test.
 */
export function createMochaScope(): MochaScope {
  /**
   * Directories of the current test, removed after it.
   */
  let directories: string[] = []

  /**
   * Sessions of the current test, closed after it.
   */
  let closes: (() => Promise<unknown>)[] = []

  /**
   * Starts a real session on a project, closing it after the test.
   *
   * @param root - Root of the project.
   * @param options - Options of the adapter.
   * @returns The session, its work directory, the files it reads, what it
   *   wrote, and the units that ended.
   */
  async function start(
    root: string,
    options?: MochaAdapterOptions,
  ): Promise<StartedSession> {
    let workDirectory = await mkdtemp(path.join(tmpdir(), 'mootant-work-'))
    directories.push(workDirectory)
    let output: { file: string | null; text: string }[] = []
    let files: SwitchedFile[] = []
    let ends = { count: 0 }
    let session = await mochaAdapter(options).start({
      onOutput: (text, file) => {
        output.push({ file, text })
      },
      onUnitEnd: () => {
        ends.count += 1
      },
      concurrency: 2,
      workDirectory,
      files,
      root,
    })
    closes.push(session.close)
    return { workDirectory, session, output, files, ends }
  }

  /**
   * Closes the sessions of the current test and removes its directories.
   */
  async function cleanUp(): Promise<void> {
    await Promise.all(closes.map(close => close()))
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await Promise.all(
      directories.map(directory =>
        rm(directory, { recursive: true, force: true }),
      ),
    )
    closes.length = 0
    directories.length = 0
  }

  /**
   * Clears what must not reach a fixture's Mocha: Mocha's options and the
   * colors of mootant's terminal, Vitest's variables and `NODE_OPTIONS`,
   * `NODE_PATH`, where pnpm's shims put the hoisted packages of the repository,
   * and `CI`, under which Mocha 12 adds a hint to the error of `--forbid-only`;
   * then turns colors off, so what Mocha prints holds no escape codes.
   */
  function clearVariables(): void {
    for (let name of Object.keys(process.env)) {
      if (CLEARED_VARIABLES.test(name)) {
        vi.stubEnv(name, undefined)
      }
    }
    vi.stubEnv('NO_COLOR', '1')
  }

  /**
   * Copies a fixture for the current test.
   *
   * @param name - Directory of the fixture under `test/fixtures/mocha`.
   * @param major - Major version of Mocha the copy gets.
   * @returns Root of the copy.
   */
  async function createProject(
    name: string,
    major: 10 | 11 | 12 = 12,
  ): Promise<string> {
    let root = await createMochaProject(name, major)
    directories.push(root)
    return root
  }

  /**
   * Makes a warning of the adapter.
   *
   * @param message - Its message.
   * @returns The diagnostic.
   */
  function warn(message: string): Diagnostic {
    return {
      code: 'config-overridden',
      severity: 'warning',
      column: null,
      line: null,
      file: null,
      message,
    }
  }

  return {
    clearVariables,
    createProject,
    directories,
    cleanUp,
    start,
    warn,
  }
}
