'use strict'

module.exports.defer = function defer(task) {
  let run = typeof task === 'function' ? task : () => {}
  setTimeout(() => {
    run()
  }, 200)
}
