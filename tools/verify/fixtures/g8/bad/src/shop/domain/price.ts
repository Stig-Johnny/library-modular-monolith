export type Price = number & { readonly __brand: 'Price' }

export function priceOf(input: number): Price {
  return input as Price
}

export function unusedHelper(): number {
  return 1
}

export function testOnlyHelper(): number {
  return 2
}

export class UnnamedError extends Error {}
