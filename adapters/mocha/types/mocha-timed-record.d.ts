import type { UnitRecord } from '../../shared/types/unit-record'
import type { MochaInspectRecord } from './mocha-inspect-record'
import type { MochaRecord } from './mocha-record'

/**
 * One line of the out file of a Mocha unit as the main process reads it: a
 * record of a kind of Mocha's own, or `late`, with `time`, the epoch
 * milliseconds of its write, or a record of the shared preload as it wrote it.
 */
export type MochaTimedRecord =
  | (Exclude<MochaRecord, MochaInspectRecord | UnitRecord> & { time: number })
  | UnitRecord
