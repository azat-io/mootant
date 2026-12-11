/**
 * Flags whose value is a file Node reads itself as it starts, before any module
 * loads: `.env` files and the Node configuration file.
 */
export const NODE_FILE_FLAGS = new Set([
  '--experimental-config-file',
  '--env-file-if-exists',
  '--config-file',
  '--env-file',
])
