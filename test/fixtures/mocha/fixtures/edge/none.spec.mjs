import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert'

import counter from '../support/count-loads.js'
import labels from '../src/label.js'

// Rows run this file alone, with --no-config. Under LOAD_LOG every unit after
// the dry run throws while Mocha still imports the file, before it made its
// runner, and the process ends on the error.
if (counter.countLoads('none') > 1) {
  setImmediate(() => {
    throw new Error('The cache was cold.')
  })
  await wait(20)
}

describe('none', function () {
  // Reaches label and checks little, so its mutants survive it.
  it('labels a name', function () {
    assert.strictEqual(typeof labels.label('none'), 'string')
  })
})
