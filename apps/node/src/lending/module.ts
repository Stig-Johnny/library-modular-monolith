export const manifest = {
  publishes: {
    patron: [
      'PatronCreated',
      'BookPlacedOnHold',
      'BookHoldCanceled',
      'BookCheckedOut',
      'BookReturned',
      'BookHoldExpired',
      'OverdueCheckoutRegistered',
      'MaximumNumberOfHoldsReached',
      'BookHoldFailed',
      'BookHoldCancelingFailed',
      'BookCheckingOutFailed',
    ],
    book: ['BookDuplicateHoldFound'],
  },
  handles: {
    book: [
      'BookInstanceAddedToCatalogue',
      'BookPlacedOnHold',
      'BookHoldCanceled',
      'BookCheckedOut',
      'BookReturned',
      'BookHoldExpired',
    ],
    dailysheet: [
      'BookPlacedOnHold',
      'BookHoldCanceled',
      'BookCheckedOut',
      'BookReturned',
      'BookHoldExpired',
      'OverdueCheckoutRegistered',
    ],
    patron: ['BookDuplicateHoldFound'],
  },
} as const
