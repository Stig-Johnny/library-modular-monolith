import test from 'node:test'
test('a call is allowed', () => {})
const runner = test as unknown as { run(options: object): void }
runner.run({ files: [] })
Reflect.get(test, 'run')
const spread = { ...test } as unknown as { run(options: object): void }
const tagged = String.raw`${test}${(0)}`
