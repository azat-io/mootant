import assert from 'node:assert'

let { getRetries } = await import('../src/settings.js')

describe('settings', function () {
  it('takes the retries given', function () {
    assert.strictEqual(getRetries({ retries: 0 }), 0)
  })

  it('falls back to the default retries', function () {
    assert.strictEqual(getRetries({}), 3)
  })
})
