import type { MutantVerdict, MutantState } from './mutant-state'
import type { Diagnostic } from '../mutant/diagnostic'
import type { LiveVerdicts } from './live-verdicts'
import type { RunCache } from '../cache/run-cache'
import type { DryAnalysis } from './dry-analysis'
import type { RunEvent } from './run-event'
import type { RunKind } from './run-kind'

/**
 * Mutable state of the batch and isolated phases of one run.
 */
export interface RunState {
  /**
   * Ids of the tests that reached any mutant of a module in the dry run,
   * selected or not, by the path of the module (`indexModuleTests`).
   */
  moduleTests: ReadonlyMap<string, ReadonlySet<string>>

  /**
   * Absolute paths each test file imports through relative specifiers, as
   * written (`readTestImports`), by test file path; a test file left out
   * imports nothing.
   */
  imports: ReadonlyMap<string, readonly string[]>

  /**
   * Test runner runs by kind; kinds that did not run are left out.
   */
  runs: Partial<Record<RunKind, number>>

  /**
   * Every pending mutant of the run by id, with its route and evidence.
   */
  mutants: Map<string, MutantState>

  /**
   * Receives the events of the run, such as the start of each run of the test
   * runner.
   */
  report(event: RunEvent): void

  /**
   * Problems found while running, such as hung or crashed workers.
   */
  diagnostics: Diagnostic[]

  /**
   * Counts of decided mutants for the live progress, or null when nothing
   * receives the events of the run.
   */
  live: LiveVerdicts | null

  /**
   * Whether isolated units of one test file may run at the same time
   * (`AdapterContext.parallelUnits`), so they form no serial chain; false or
   * omitted when they run one after another.
   */
  parallelUnits?: boolean

  /**
   * Verdicts of earlier runs to reuse and the evidence of this run to store, or
   * null when the cache is off.
   */
  cache: RunCache | null

  /**
   * Coverage and stability read from the dry run.
   */
  analysis: DryAnalysis

  /**
   * How try limits grow from the dry run.
   */
  limits: LimitSettings

  /**
   * Test files expected to run at once; a run that confirms timeouts uses half.
   */
  workers: number

  /**
   * Directory that display paths of diagnostics are relative to.
   */
  root: string
}

/**
 * One mutant planned in one test file on the isolated path.
 */
export interface IsolatedRequest {
  /**
   * Kills of earlier units of the mutant in the test file that have not counted
   * yet, oldest first; omitted when none.
   */
  kills?: MutantVerdict[]

  /**
   * Whether an earlier unit of the mutant in the test file was inconclusive:
   * something else stopped the tests that reach the mutant before they got to
   * it, so an inconclusive unit now gives `Error`; false or omitted when none
   * was.
   */
  inconclusive?: boolean

  /**
   * Whether the unit confirms a timeout of an earlier unit.
   */
  confirming: boolean

  /**
   * Whether an earlier unit of the mutant in the test file crashed, so a crash
   * of this one kills.
   */
  crashed: boolean

  /**
   * Whether the unit already went missing once.
   */
  retried: boolean

  /**
   * Whether the unit confirms a hit-limit timeout, with `factor × floor` more
   * site evaluations than planned.
   */
  raised: boolean

  /**
   * Id of the mutant.
   */
  mutant: string

  /**
   * Key of the test file (`getTestFileKey`).
   */
  file: string
}

/**
 * How try limits grow from the dry run (see `RunConfig`), with defaults filled
 * in.
 */
export interface LimitSettings {
  /**
   * Per-try timeout: `ceil(factor × dry duration) + constant` milliseconds.
   */
  timeout: { constant: number; factor: number }

  /**
   * Hit limit of a try or of loading a test file: `max(floor, factor × dry
   * hits)`. A unit that confirms a hit-limit timeout gets `factor × floor`
   * more.
   */
  hitLimit: { factor: number; floor: number }
}

/**
 * One mutant tried in one test of a batch plan.
 */
export interface PlannedTry {
  /**
   * Id of the mutant.
   */
  mutant: string

  /**
   * Id of the test.
   */
  test: string
}
