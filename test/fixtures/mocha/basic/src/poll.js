'use strict'

module.exports.waitFor = function waitFor(check) {
  return new Promise(resolve => {
    let timer = setInterval(() => {
      if (check()) {
        clearInterval(timer)
        resolve()
      }
    }, 10)
  })
}
