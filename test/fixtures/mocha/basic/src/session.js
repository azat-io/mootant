'use strict'

module.exports.connect = function connect(url) {
  if (!url.startsWith('memory:')) {
    throw new Error(`Cannot connect to ${url}`)
  }
  return { items: [], open: true, url }
}

module.exports.reset = function reset(session) {
  if (!session.open) {
    throw new Error('The session is closed')
  }
  session.items.length = 0
}

module.exports.check = function check(session) {
  if (session.items.length > 1) {
    throw new Error('A test left more than one item behind')
  }
}

module.exports.close = function close(session) {
  if (session.open === false) {
    throw new Error('The session is closed already')
  }
  session.open = false
}
