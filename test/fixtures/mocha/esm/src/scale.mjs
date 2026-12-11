export function scale(value, factor) {
  return value * factor
}

export function isShrinking(factor) {
  return factor < 1
}
