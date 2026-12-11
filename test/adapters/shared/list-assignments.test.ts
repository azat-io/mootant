import { describe, expect, it } from 'vitest'

import { listAssignments } from '../../../adapters/shared/list-assignments'

describe('listAssignments', () => {
  it('tells exported variables, those before the command name, and those after env and cross-env apart', () => {
    let before = [
      'A=1',
      'B=$X',
      'D=2',
      'A=3',
      'env',
      'GIVEN=x',
      'cross-env',
      '--silent',
      'SET=y',
      'jest',
    ]

    expect(listAssignments(before, [0, 0, 1])).toStrictEqual([
      { place: 'exported', written: '1', command: 0, name: 'A' },
      { place: 'exported', written: '$X', command: 0, name: 'B' },
      { place: 'exported', written: '2', command: 1, name: 'D' },
      { place: 'temporary', written: '3', command: 2, name: 'A' },
      { place: 'given', name: 'GIVEN', written: 'x', command: 2 },
      { place: 'cross-env', written: 'y', name: 'SET', command: 2 },
    ])
  })

  it('numbers the variables of a script without exports from 0', () => {
    expect(listAssignments(['NODE_ENV=test', 'jest'], [])).toStrictEqual([
      { place: 'temporary', name: 'NODE_ENV', written: 'test', command: 0 },
    ])
  })

  it('reads a value whole, = and line breaks included, and takes a word whose name starts with a digit for the command name', () => {
    expect(listAssignments(['A=x=y\nz', '1B=2', 'C=3'], [])).toStrictEqual([
      { place: 'temporary', written: 'x=y\nz', command: 0, name: 'A' },
      { place: 'given', written: '3', command: 0, name: 'C' },
    ])
  })
})
