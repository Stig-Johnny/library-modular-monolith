# Writing a contract

Give a contract a stable name, an owner, a version, and an example another implementation can test. Use the same names in the diagram, code and tests. Put the expected result beside the diagram. A sequence of messages alone cannot tell you who still holds the book.

## Names and versions

For a new portable contract, use a short identifier and positive integer, for example `place-hold/v1`. Record its owner and compatible inputs in its contract file. A breaking change gets a new version. Keep both versions readable while callers migrate, then retire the old one.

This library's Mermaid reader already recognizes particular markers. A structural diagram carries a line such as `%% contract: modules`. A sequence diagram carries `%% contract: flow` and `%% test: place-on-hold`. The latter ties the drawing to the recorded test. Keep the version in the surrounding document or wire envelope when the reader expects a fixed marker. [Module contract](architecture/modules.md) · [Place-on-hold contract](architecture/flows/place-on-hold.md)

## Event envelope

An event names its type and wire version separately. `BookPlacedOnHold/v1` on paper corresponds to `"type": "BookPlacedOnHold", "schemaVersion": 1` on the wire. The library stores occurrence time as Unix milliseconds.

```json
{
  "eventId": "evt-2",
  "type": "BookPlacedOnHold",
  "schemaVersion": 1,
  "occurredAt": 1850000000000,
  "aggregateId": "patron-7",
  "causationId": "evt-1",
  "correlationId": "request-9",
  "payload": { "bookId": "copy-4" }
}
```

The example shows the envelope and an abbreviated payload. Give each publication its own `eventId`. Carry the operation's `correlationId` through the whole chain. `causationId` identifies the triggering message, or is null at the root. A consumer validates required fields and supported versions before applying effects. [Envelope type](../apps/node/src/commons/event.ts) · [Publishers and handlers](architecture/events.md)

## Unknown fields

At an external trust boundary, reject an unrecognized input field or option and tell the caller where it failed. Within a module, readers of supported versions accept extra fields and validate the ones they consume. A new required field or a changed meaning needs a migration. Exercise both cases in tests. [Runtime safety](adr/0006-runtime-safety.md) · [HTTP boundary tests](../apps/node/test/lending/patronprofile.test.ts)
