enum Factor {
  Double = 2,
}

export function double(value: number): number {
  return value * Factor.Double
}
