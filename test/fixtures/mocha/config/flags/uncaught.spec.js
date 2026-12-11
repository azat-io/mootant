// Mocha fails the test with the error, or throws it again under
// --allow-uncaught, which ends the process.
describe('uncaught', () => {
  it('throws outside the test', done => {
    setImmediate(() => {
      throw new Error('Thrown outside the test')
    })
    setTimeout(done, 100)
  })
})
