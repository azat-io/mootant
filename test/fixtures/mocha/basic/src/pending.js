'use strict'

module.exports.checkPlatform = function checkPlatform(platform) {
  if (platform === '') {
    throw new Error('No platform given')
  }
}

module.exports.checkRuntime = function checkRuntime(version) {
  if (!version.startsWith('v')) {
    throw new Error(`Not a runtime version: ${version}`)
  }
}
