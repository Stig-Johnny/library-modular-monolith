import type { BookId } from '../../../catalogue/index.ts'
import { bookIdOf } from '../../../catalogue/index.ts'
import {
  err,
  libraryBranchIdOf,
  ok,
  ValidationError,
  type FlowRecorder,
  type HttpHandler,
  type HttpResponse,
  type Result,
} from '../../../commons/index.ts'
import {
  PATRON_NOT_FOUND,
  patronIdOf,
  type PlaceOnHoldInput,
  type PlaceOnHoldRejection,
} from '../../patron/index.ts'

type PatronProfileDependencies = {
  placeOnHold: (
    input: PlaceOnHoldInput,
  ) => Result<unknown, PlaceOnHoldRejection>
  recorder: FlowRecorder
}

type HoldRequest = {
  bookId: BookId
  holdDays: number | null
}

// The diagram's message text, with the literal {patronId} (flows/place-on-hold.md, G5).
const PLACE_ON_HOLD_MESSAGE = 'POST /profiles/{patronId}/holds'
const HOLD_REQUEST_KEYS: readonly string[] = [
  'bookId',
  'libraryBranchId',
  'numberOfDays',
]

function rejectionResponse(status: number, reason: string): HttpResponse {
  return { status, body: JSON.stringify({ reason }) }
}

function parseHoldRequest(
  body: string,
): Result<HoldRequest, ValidationError> {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return err(new ValidationError('body', 'body must be a JSON object'))
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return err(new ValidationError('body', 'body must be a JSON object'))
  }
  // The parsed JSON is untrusted: every key is checked before a field is read.
  const fields = parsed as Record<string, unknown>
  for (const key of Object.keys(fields)) {
    if (!HOLD_REQUEST_KEYS.includes(key)) {
      return err(new ValidationError('body', `unknown field: ${key}`))
    }
  }
  const bookIdText = fields['bookId']
  if (typeof bookIdText !== 'string') {
    return err(new ValidationError('bookId', 'bookId must be a string'))
  }
  const libraryBranchIdText = fields['libraryBranchId']
  if (typeof libraryBranchIdText !== 'string') {
    return err(
      new ValidationError(
        'libraryBranchId',
        'libraryBranchId must be a string',
      ),
    )
  }
  const numberOfDays = fields['numberOfDays']
  let holdDays: number | null
  if (numberOfDays === undefined || numberOfDays === null) {
    holdDays = null
  } else if (typeof numberOfDays === 'number') {
    holdDays = numberOfDays
  } else {
    return err(
      new ValidationError(
        'numberOfDays',
        'numberOfDays must be a number or null',
      ),
    )
  }
  const bookId = bookIdOf(bookIdText)
  if (!bookId.ok) return bookId
  // ADR 0003: the branch is validated but not used; lending takes it from its own copy of the
  // book, which is the branch the hold is recorded at.
  const libraryBranchId = libraryBranchIdOf(libraryBranchIdText)
  if (!libraryBranchId.ok) return libraryBranchId
  return ok({ bookId: bookId.value, holdDays })
}

/**
 * The patron profile's HTTP routes (J07-3): the original's PatronProfileController, recorded from
 * the request on (G5), with F7's status codes instead of the original's 500 per rejection.
 */
export function createPatronProfileRoutes(
  dependencies: PatronProfileDependencies,
): HttpHandler {
  const { placeOnHold, recorder } = dependencies
  return (request) => {
    const segments = request.path.startsWith('/')
      ? request.path.slice(1).split('/')
      : []
    const [first, patronSegment, third] = segments
    if (
      segments.length !== 3 ||
      first !== 'profiles' ||
      third !== 'holds' ||
      patronSegment === undefined ||
      patronSegment.length === 0
    ) {
      return rejectionResponse(404, 'no such route')
    }
    if (request.method !== 'POST') {
      return rejectionResponse(405, 'method not allowed')
    }
    // G5: the request is recorded before its body is read, so a malformed request still shows
    // that it reached patronprofile.
    recorder.record({
      sender: 'actor',
      receiver: 'patronprofile',
      kind: 'call',
      name: PLACE_ON_HOLD_MESSAGE,
      publication: null,
    })

    const patronId = patronIdOf(patronSegment)
    if (!patronId.ok) return rejectionResponse(400, patronId.error.message)
    const hold = parseHoldRequest(request.body)
    if (!hold.ok) return rejectionResponse(400, hold.error.message)

    const result = placeOnHold({
      patronId: patronId.value,
      bookId: hold.value.bookId,
      holdDays: hold.value.holdDays,
    })
    if (result.ok) return { status: 200, body: '' }
    const rejection = result.error
    if (rejection instanceof ValidationError) {
      return rejectionResponse(400, rejection.message)
    }
    if (rejection.reason === PATRON_NOT_FOUND) {
      return rejectionResponse(404, PATRON_NOT_FOUND)
    }
    return rejectionResponse(422, rejection.reason)
  }
}
