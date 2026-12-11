let assert = require('node:assert')

describe('parent', () => {
  it('sees the variable that a Node flag of the command set', () => {
    assert.strictEqual(process.env.OWN, 'parent')
  })

  it('runs without the module that a Node flag of the command loads', () => {
    assert.strictEqual(globalThis.own, undefined)
  })

  it('runs the module of NODE_OPTIONS again on the variable it set', () => {
    assert.strictEqual(process.env.COUNT, '2')
  })
})
