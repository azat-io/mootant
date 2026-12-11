'use strict'

module.exports.reply = function reply(message, callback) {
  if (message.length > 0) {
    setImmediate(() => {
      callback(message)
    })
  }
}
