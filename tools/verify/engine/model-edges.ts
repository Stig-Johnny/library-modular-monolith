import type { Place } from './model-format.ts'

/** Both ports use module boundaries and the source module's component chart to name an edge. */
export function configuredPlaceEdges(componentCharts: ReadonlyMap<string, string>, from: Place, to: Place) {
  const crossing = from.module !== to.module
  const target = crossing ? to.module : to.component
  const component = componentCharts.has(from.module) && from.component !== null &&
    target !== null && (crossing || target !== from.component) ? `${from.component} --> ${target}` : null
  return { module: crossing ? `${from.module} --> ${to.module}` : null, component }
}
