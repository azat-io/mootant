'use strict'

module.exports.connect = function connect(url) {
  if (!url.startsWith('db:')) {
    throw new Error(`Cannot connect to ${url}`)
  }
  return { url }
}
