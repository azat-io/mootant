interface Price {
  currency: string
  amount: number
  notes: string[]
}

// The tests read only the amount, so a mutant that drops the currency, or puts
// undefined into the notes, changes nothing they see, though a type check
// refuses the first, and a strict one both.
export function price(quantity: number, unit: number, currency: string): Price {
  return { amount: quantity * unit, notes: [], currency }
}
