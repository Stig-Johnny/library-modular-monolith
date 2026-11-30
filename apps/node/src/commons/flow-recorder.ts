/**
 * One message of a recorded flow (G5): a line of the flow log without `flow` and `seq`, which the
 * log writer in main.ts adds. Declared here because src may not import tools/ (G1: "import leaves
 * src"); tools/verify/flows.test.ts holds this shape equal to flows.ts's FlowRecord. Not exported:
 * callers reach it as the parameter of FlowRecorder's record.
 */
type FlowMessage = {
  /** A component, or `actor` for a call from outside the app. */
  sender: string
  receiver: string
  /** `call` is a diagram `->>`; `event` one delivery of a published event (`-->>`). */
  kind: 'call' | 'event'
  /** The message as the diagram writes it. */
  name: string
  /** The event's id for a delivery; null for a call. */
  publication: string | null
}

export type FlowRecorder = {
  record(message: FlowMessage): void
}

/** The default everywhere: an app that is not recording a flow records nothing. */
export const noFlowRecorder: FlowRecorder = {
  record() {},
}
