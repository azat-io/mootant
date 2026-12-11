import { describe, expect, it } from 'vitest'

import type { LateRecord } from '../../../../adapters/shared/types/late-record'

import { countLate } from '../../../../adapters/shared/preload/count-late'
import { createTestRuntime } from '../../../helpers/create-test-runtime'

/**
 * Starts the count on a fresh runtime and evaluates sites through its coverage.
 *
 * @param sites - Ids of the sites of the end record, or null.
 * @param ids - Ids of the sites evaluated, in order.
 * @returns The records written and the count at the end.
 */
function evaluate(
  sites: string[] | null,
  ids: string[],
): { records: LateRecord[]; count: number } {
  let runtime = createTestRuntime({ coverage: new Set<string>(), hits: 40 })
  let records: LateRecord[] = []
  let count = countLate(runtime, sites, record => {
    records.push(record)
  })
  for (let id of ids) {
    runtime.coverage!.add(id)
  }
  return { count: count(), records }
}

describe('countLate', () => {
  it('writes the count at each power of two and each site first evaluated that the end record does not list', () => {
    let { records, count } = evaluate(['x', 'y'], ['y', 'z', 'x', 'z', 'w'])

    expect(records).toStrictEqual(
      [
        { covers: [], hits: 1 },
        { covers: ['z'], hits: 2 },
        { covers: [], hits: 4 },
        { covers: ['w'], hits: 5 },
      ].map(fields => ({
        environment: [],
        kind: 'late',
        files: [],
        ...fields,
      })),
    )
    expect(count).toBe(5)
  })

  it('writes only the count at each power of two without the sites of the end record', () => {
    let { records, count } = evaluate(null, ['a', 'a', 'b', 'c', 'a'])

    expect(records.map(record => [record.covers, record.hits])).toStrictEqual([
      [[], 1],
      [[], 2],
      [[], 4],
    ])
    expect(count).toBe(5)
  })
})
