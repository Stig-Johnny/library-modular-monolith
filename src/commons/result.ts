export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E }

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value }
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error }
}

export function trimmedNonEmpty(
  field: string,
  input: string,
): Result<string, ValidationError> {
  const trimmed = input.trim()
  if (trimmed.length === 0) {
    return err(new ValidationError(field, `${field} must not be empty`))
  }
  return ok(trimmed)
}

// For a value read back from storage: a stored value that fails its own check is corrupt data,
// not a rejection for the caller to handle.
export function valueOrThrow<T, E extends Error>(result: Result<T, E>): T {
  if (!result.ok) throw result.error
  return result.value
}

export class ValidationError extends Error {
  readonly field: string

  constructor(field: string, message: string) {
    super(message)
    this.name = 'ValidationError'
    this.field = field
  }
}
