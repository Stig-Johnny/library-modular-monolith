// A single Durable Object serializes this state. A lease is shared by the two backend namespaces.
const minute = 60_000
const day = 24 * 60 * minute
export const leaseDuration = 10 * minute
export const idleDuration = 2 * minute

export function admit(state, digest, operation, now) {
  const today = Math.floor(now / day)
  if (state.day !== today) { state.day = today; state.opened = 0 }
  state.leases = (state.leases ?? []).filter(lease => now < lease.expires && now < lease.idle)
  const lease = state.leases.find(item => item.digest === digest)
  if (operation === 'open') {
    if (lease || state.leases.length >= 2 || state.opened >= 12) return { status: 429 }
    state.opened++
    state.leases.push({ digest, expires: now + leaseDuration, idle: now + idleDuration, since: now, calls: 0 })
    return { status: 201 }
  }
  if (!lease) return { status: 401 }
  if (now >= lease.since + minute) { lease.since = now; lease.calls = 0 }
  if (lease.calls >= 30) return { status: 429 }
  lease.calls++
  if (operation !== 'stream') lease.idle = now + idleDuration
  return { status: 200, until: Math.min(lease.expires, lease.idle) }
}
