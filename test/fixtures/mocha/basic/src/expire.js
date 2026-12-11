'use strict'

module.exports.expire = function expire(entry, ttl, callback) {
  setTimeout(callback, ttl, { ...entry, expired: true })
  return entry
}
