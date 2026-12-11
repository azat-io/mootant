import assert from 'node:assert'

import { eighth } from '../lib/eighth.mts'

// Out of the config's spec: Node cannot strip the enum of the module, so only a
// command that loads tsx runs this file.
describe('eighth', function () {
  it('takes an eighth of a number', function () {
    assert.strictEqual(eighth(16), 2)
  })
})
