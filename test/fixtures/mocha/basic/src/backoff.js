'use strict'

// Waits nothing before the first attempt, and longer before the later ones.
module.exports.backoff = function backoff(attempt) {
  return attempt > 1 ? 120 : 0
}
