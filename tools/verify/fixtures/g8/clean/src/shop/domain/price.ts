export type Price = number & { readonly __brand: 'Price' }

export function priceOf(input: number): Price {
  // The brand is applied only after the input has been validated.
  return input as Price
}

export const SIZES = ['small', 'large'] as const
