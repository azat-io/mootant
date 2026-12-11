'use strict'

module.exports.countDown = function countDown(from) {
  let steps = 0
  for (let value = from; value > 0; value--) {
    steps++
  }
  return steps
}

module.exports.isFinished = function isFinished(steps) {
  return steps === 0
}
