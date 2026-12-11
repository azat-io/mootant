'use strict'

module.exports.handle = function handle(command) {
  if (command === 'quit') {
    process.exit(0)
  }
  return `ran ${command}`
}
