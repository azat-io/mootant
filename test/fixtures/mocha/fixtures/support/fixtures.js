'use strict'

let { createServer } = require('node:net')

let { empty, fill, stock } = require('../src/stock.js')
let { countLoads } = require('./count-loads.js')

// The server that global setup starts when STOCK_PORT is set.
let server = null

function wait(milliseconds) {
  return new Promise(resolve => {
    setTimeout(resolve, milliseconds)
  })
}

// Resolves once the server listens on the port. A taken port rejects, or, with
// `retry`, makes it try again every 50 ms until the port is free.
function listen(port, retry) {
  return new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.on('error', error => {
      if (retry && error.code === 'EADDRINUSE') {
        setTimeout(() => server.listen(port), 50)
      } else {
        reject(error)
      }
    })
    server.listen(port)
  })
}

// Fills the stock that the tests read, as a supplier would after a while. With
// STOCK_PORT it then starts the project's server on that port and waits until
// it listens, so a taken port fails setup; STOCK_LISTEN=retry tries again until
// the port is free, and STOCK_LISTEN=later does not wait, so a taken port gives
// an uncaught error once setup has ended. Under LOAD_LOG every load of these
// fixtures but the first finds the port taken, as a server of another unit
// would hold it.
exports.mochaGlobalSetup = async function mochaGlobalSetup() {
  await wait(50)
  fill(stock, ['apple', 'apple', 'pear'])
  if (!process.env.STOCK_PORT) {
    return
  }
  let port = Number(process.env.STOCK_PORT)
  if (countLoads('fixtures') > 1) {
    createServer()
      .on('error', () => {})
      .listen(port)
      .unref()
  }
  server = createServer()
  if (process.env.STOCK_LISTEN === 'later') {
    server.listen(port)
    return
  }
  await listen(port, process.env.STOCK_LISTEN === 'retry')
}

// Closes the server and empties the stock after a while. STOCK_TEARDOWN=exit
// then ends the process, as a project that stops what lingers does, and
// STOCK_TEARDOWN=fail fails it.
exports.mochaGlobalTeardown = async function mochaGlobalTeardown() {
  server?.close()
  await wait(50)
  empty(stock)
  if (process.env.STOCK_TEARDOWN === 'exit') {
    process.exit(0)
  }
  if (process.env.STOCK_TEARDOWN === 'fail') {
    throw new Error('The stock report could not be written.')
  }
}
