'use strict'

module.exports.countDown = function countDown(steps) {
  if (steps < 0) {
    return 0
  }
  let turns = 0
  for (let left = steps; left > 0; left -= 1) {
    turns += 1
  }
  return turns
}
