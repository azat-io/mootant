import type { UnitEndRecord } from '../../shared/types/unit-end-record'
import type { LateRecord } from '../../shared/types/late-record'
import type { UnitRecord } from '../../shared/types/unit-record'
import type { MochaInspectRecord } from './mocha-inspect-record'

/**
 * One line of the out file of a Mocha test process. The preload writes each
 * record when it happens, synchronously, so a process that is stopped or exits
 * without Node's `exit` event keeps what it wrote so far. In a unit it adds
 * `time`, the epoch milliseconds of the write, to each record of a kind of
 * Mocha's own and to `late`; of the shared preload's kinds, `start` has the
 * time the unit started, and `served`, `mismatched` and `load` have none, nor
 * has the inspect's record.
 */
export type MochaRecord =
  | {
      /**
       * Ids of the sites evaluated while the try ran, sorted, or null when
       * coverage is not collected (isolated units).
       */
      covers: string[] | null

      /**
       * First line of the failure, at most 200 code units, or null.
       */
      message: string | null

      /**
       * Absolute path of the file that defined the test, or null for a test
       * Mocha gave no file.
       */
      file: string | null

      /**
       * Earlier tests of the process with the same name.
       */
      occurrence: number

      /**
       * Whether the test failed by running past Mocha's timeout.
       */
      timedOut: boolean

      /**
       * Milliseconds the test ran, with its hooks and every attempt.
       */
      duration: number

      /**
       * Whether the active mutant's site had returned true in the process when
       * the test failed, or when the try ended for a test that did not fail.
       */
      reached: boolean

      /**
       * Whether the test was skipped: pending, or ended by `this.skip()`.
       */
      skipped: boolean

      /**
       * False for a test that Mocha skipped without beginning it, as `it.skip`,
       * a test without a body or one that a `before all` hook's `this.skip()`
       * skipped; true for every other try.
       */
      started: boolean

      /**
       * Whether the test failed.
       */
      failed: boolean

      /**
       * Full name of the test: the titles of its suites and its own, joined by
       * `>`.
       */
      name: string

      /**
       * Site evaluations while the try ran.
       */
      hits: number

      /**
       * Kind of the record: a test of the unit ended, or failed after it ended.
       */
      kind: 'try'
    }
  | ({
      /**
       * Ids of the sites evaluated outside the tries that wrote a record, as a
       * try still open at the exit writes none, sorted, or null when coverage
       * is not collected (isolated units).
       */
      covers: string[] | null

      /**
       * Whether Mocha's `done` wrote the record at the end of its run, or the
       * exit of the process, which `done` never reached.
       */
      via: 'done' | 'exit'

      /**
       * Whether the active mutant's site returned true in the process.
       */
      reached: boolean

      /**
       * Site evaluations of the whole process, in tries and outside them.
       */
      total: number

      /**
       * Site evaluations outside the tries that wrote a record.
       */
      hits: number
    } & UnitEndRecord)
  | {
      /**
       * Kind of the failed hook, or null for `--fail-zero`.
       */
      type: 'before all' | 'after all' | null

      /**
       * Whether the hook failed by running past Mocha's timeout.
       */
      timedOut: boolean

      /**
       * Whether the active mutant's site had returned true in the process at
       * the failure.
       */
      reached: boolean

      /**
       * First line of the failure, at most 200 code units.
       */
      message: string

      /**
       * Kind of the record: a `before all` or `after all` hook failed, or
       * `--fail-zero` failed a run without tests.
       */
      kind: 'hook'
    }
  | {
      /**
       * State of Mocha's runner when the error came, or `none` before mootant's
       * reporter had one.
       */
      state: 'running' | 'stopped' | 'idle' | 'none'

      /**
       * Kind of the record: an uncaught error reached the process, whether or
       * not Mocha charged it to a test or hook.
       */
      kind: 'uncaught'

      /**
       * Whether the active mutant's site had returned true in the process when
       * the error came.
       */
      reached: boolean

      /**
       * First line of the error, at most 200 code units.
       */
      message: string
    }
  | {
      /**
       * Absolute path of the file that defined the test, or null for a test
       * Mocha gave no file.
       */
      file: string | null

      /**
       * Earlier tests of the process with the same name.
       */
      occurrence: number

      /**
       * Mocha's timeout of the test in milliseconds; 0 for none.
       */
      timeout: number

      /**
       * Kind of the record: Mocha began an attempt of a test.
       */
      kind: 'open'

      /**
       * Full name of the test: the titles of its suites and its own, joined by
       * `>`.
       */
      name: string
    }
  | {
      /**
       * Whether the fixtures started, ended, or failed.
       */
      phase: 'start' | 'error' | 'end'

      /**
       * Which fixtures: global setup or global teardown.
       */
      type: 'teardown' | 'setup'

      /**
       * First line of the failure, at most 200 code units, or null when the
       * fixtures did not fail.
       */
      message: string | null

      /**
       * Kind of a record of the global fixtures, which Mocha runs around its
       * runner.
       */
      kind: 'fixture'
    }
  | {
      /**
       * Whether the active mutant's site had returned true in the process at
       * the failure.
       */
      reached: boolean

      /**
       * First line of the error, at most 200 code units.
       */
      message: string

      /**
       * Kind of the record: an uncaught error came while the runner ran with no
       * test or hook to charge, and Mocha failed a runnable of its own for it.
       */
      kind: 'stray'
    }
  | {
      /**
       * Kind of the record: a file threw or rejected while Mocha loaded it, and
       * Mocha stops before it runs.
       */
      kind: 'load-error'

      /**
       * First line of the error, at most 200 code units.
       */
      message: string

      /**
       * Absolute path of the file Mocha was loading.
       */
      file: string
    }
  | {
      /**
       * Kind of the record: the site evaluations of the process first passed
       * the hit limit; the evaluation that did throws.
       */
      kind: 'crossed'

      /**
       * Site evaluations of the process, that one included.
       */
      hits: number
    }
  | {
      /**
       * Kind of the record: the active mutant's site returned true for the
       * first time.
       */
      kind: 'reached'

      /**
       * Site evaluations of the process, that one included.
       */
      hits: number
    }
  | {
      /**
       * Mocha's timeout of the hook in milliseconds; 0 for none.
       */
      timeout: number

      /**
       * Kind of the record: Mocha began a hook, in a dry run.
       */
      kind: 'beat'
    }
  | {
      /**
       * Kind of the record: Mocha's runner started the run, the real one rather
       * than the one Mocha makes up for an uncaught error before it.
       */
      kind: 'run'
    }
  | {
      /**
       * Kind of the record: Mocha loaded a file.
       */
      kind: 'spec'

      /**
       * Absolute path of the file.
       */
      file: string
    }
  | MochaInspectRecord
  | LateRecord
  | UnitRecord
