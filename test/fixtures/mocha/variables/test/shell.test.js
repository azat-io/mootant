const assert = require('node:assert')

describe('shell', () => {
  it('reads the variables of the terminal and the shell', () => {
    let { TERM_PROGRAM, ZSH_NAME, SHELL, _ } = process.env
    assert.strictEqual(
      [TERM_PROGRAM, ZSH_NAME, SHELL, _].every(
        value => value === undefined || typeof value === 'string',
      ),
      true,
    )
  })
})
