'use strict'

module.exports.remember = function remember(registry, name) {
  registry.add(name)
  // Keeps the last name on the global object once the registry grows large,
  // for a debugger to find.
  if (registry.size > 100) {
    globalThis.lastRemembered = name
  }
}
