/**
 * Pattern of the `node_modules` segment of a path, with either separator, as
 * paths on Windows hold backslashes.
 */
export const PACKAGES_PATTERN = /[/\\]node_modules[/\\]/u
