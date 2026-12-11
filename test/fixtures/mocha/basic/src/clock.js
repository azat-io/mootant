'use strict'

// Logs a reminder now and once more after a delay, and returns the timer.
module.exports.remind = function remind(message, delay) {
  console.log(message)
  return setTimeout(() => {
    console.log(message)
  }, delay)
}
