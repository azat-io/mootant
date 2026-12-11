'use strict'

module.exports.whenReady = function whenReady(queue) {
  return new Promise(resolve => {
    queue.push(resolve)
  })
}
