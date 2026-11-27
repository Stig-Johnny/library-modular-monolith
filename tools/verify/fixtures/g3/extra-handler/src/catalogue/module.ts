export const manifest = {
  publishes: { catalogue: ['BookInstanceAddedToCatalogue'] },
  handles: { catalogue: ['BookPlacedOnHold'] },
} as const
