'use strict'

module.exports.schedule = function schedule(job, delay) {
  setTimeout(() => {
    if (typeof job !== 'function') {
      throw new TypeError('The job is not a function')
    }
    job()
  }, delay)
}
