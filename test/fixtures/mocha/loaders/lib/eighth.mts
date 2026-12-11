enum Divisor {
  Eighth = 8,
}

export function eighth(value: number): number {
  return value / Divisor.Eighth
}
