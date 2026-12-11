'use strict'

module.exports.remember = function remember(cache, key, value, ttl) {
  cache.set(key, value)
  setTimeout(() => {
    cache.delete(key)
  }, ttl)
  return cache.size > 0
}
