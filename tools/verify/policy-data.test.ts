import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { checkCSharpPlacement, checkLockFile, checkProject } from './dotnet-build-files.ts'
import { readConfigFile } from './engine/config-data.ts'
import { validateBuildPolicy, validateParityPolicy, validateRuleNotes } from './engine/policy-data.ts'
import { RULES } from './rules.ts'

const repo = path.resolve(import.meta.dirname, '../..')
const project = 'tests/Library.Tests/Library.Tests.csproj'
const policyFile = (name: string) => readConfigFile(repo, 'tools/verify/config/' + name + '.json')
const build = () => validateBuildPolicy(policyFile('dotnet-build'), project)
const ruleIds = RULES.map(rule => rule.id)

test('V-7: every protected file path and digest agrees with the pre-build gate', () => {
  const { pins } = build()
  assert.equal(pins.length, 19)
  for (const pin of pins) {
    const bytes = readFileSync(path.join(repo, 'apps/dotnet', pin.path))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pin.sha256, pin.path)
  }
})

test('V-7: all fifteen lock approvals and four direct grants agree with the existing readers', () => {
  const { framework, packages } = build()
  assert.equal(packages.length, 15)
  assert.equal(packages.filter(pkg => pkg.direct).length, 4)
  for (const { id, version, direct, contentHash } of packages) {
    const xml = '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="' + id
      + '" Version="' + version + '" /></ItemGroup></Project>'
    assert.equal(checkProject(xml, () => false).length === 0, direct, id)
    const lock = JSON.stringify({ version: 1, dependencies: {
      [framework]: { [id]: { type: direct ? 'Direct' : 'Transitive', resolved: version, contentHash } },
    } })
    assert.deepEqual(checkLockFile(lock), [], id)
  }
})

test('V-7: the existing placement gate recognizes the configured C# files, symbols and factory shape', () => {
  const placement = build().placement
  const kernel = 'src/Library.Commons/'
  const module = 'src/Library.Example/'
  function checkGrant(file: string, word: string, otherFile: string): void {
    assert.deepEqual(checkCSharpPlacement(file, word), [], file + ' permits ' + word)
    assert.ok(checkCSharpPlacement(otherFile, word).length > 0, otherFile + ' refuses ' + word)
  }

  assert.equal(placement.deferredWorkTypes.length, 2)
  for (const token of placement.deferredWorkTypes) checkGrant(kernel + placement.deferredWorkFile, token, kernel + 'Other.cs')
  assert.equal(placement.sqlTextFiles.length, 2)
  for (const file of placement.sqlTextFiles) {
    for (const symbol of [placement.sqlTextType, placement.appendLiteral, placement.appendFormatted]) {
      checkGrant(kernel + file, symbol, kernel + 'Other.cs')
    }
  }
  checkGrant(kernel + placement.driverFile, 'SqliteConnection', kernel + 'Other.cs')
  const factory = module + 'Example' + placement.factorySuffix
  checkGrant(factory, placement.driverType + '.' + placement.open + '()', module + 'Other.cs')
  checkGrant(factory, 'x.' + placement.open + '()', module + 'Other.cs')
  checkGrant(factory, placement.driverType, module + 'Other.cs')
  checkGrant(module + placement.internalsFile, '[assembly: InternalsVisibleTo("Library.Tests")]', kernel + placement.internalsFile)
})

test('V-7: the parity inventory contains nine exceptions in three reason groups', () => {
  const exceptions = validateParityPolicy(policyFile('parity-exceptions'))
  assert.equal(exceptions.length, 9)
  assert.equal(new Set(exceptions.map(item => item.reason)).size, 3)
})

test('V-7: the rule metadata reproduces every registered summary and motivation', () => {
  const notes = validateRuleNotes(policyFile('rule-notes'), ruleIds)
  assert.deepEqual(notes, RULES.map(({ id, summary, motivatedBy }) => ({ id, summary, motivatedBy })))
})

test('V-7: protected policy rejects ambiguous pins, package grants and placement scopes', () => {
  const policy = build()
  const pin = policy.pins[0]
  const pkg = policy.packages[0]
  assert.ok(pin && pkg)
  const check = (change: object) => validateBuildPolicy({ ...policy, ...change }, project)
  assert.throws(() => check({ schemaVersion: 2 }), /version/)
  assert.throws(() => check({ pins: [...policy.pins, pin] }), /duplicate/)
  assert.throws(() => check({ pins: [{ ...pin, path: '../project' }] }), /relative path/)
  assert.throws(() => check({ pins: [{ ...pin, sha256: '1' }] }), /sha256/)
  assert.throws(() => validateBuildPolicy(policy, 'tests/Other.csproj'), /build target/)
  assert.throws(() => check({ packages: [...policy.packages, { ...pkg, id: pkg.id.toUpperCase() }] }), /duplicate/)
  assert.throws(() => check({ packages: [{ ...pkg, contentHash: 'unused' }] }), /contentHash/)
  assert.throws(() => check({ packages: [{ ...pkg, direct: 'false' }] }), /boolean/)
  const host = policy.hosts[0]
  assert.ok(host)
  assert.throws(() => check({ hosts: [host, host] }), /duplicate/)
  assert.throws(() => check({ hosts: [{ ...host, project: 'demo/Unpinned.csproj' }] }), /protected project file pin/)
  assert.throws(() => check({ hosts: [{ ...host, transport: '../Escape.cs' }] }), /transport/)
  assert.throws(() => check({ placement: { ...policy.placement, driverFile: 'Domain/Other.cs' } }), /driverFile/)
  assert.throws(() => check({ placement: { ...policy.placement, factoryPattern: 'any' } }), /unknown field/)
})

test('V-7: each parity title has one reason and each registered rule has exactly one note', () => {
  const group = { titles: ['same title'], reason: 'first reason' }
  const groups = [group, { ...group, reason: 'different reason' }]
  assert.throws(() => validateParityPolicy({ schemaVersion: 1, groups }), /duplicate/)
  assert.throws(() => validateParityPolicy({ schemaVersion: 1, groups: [{ ...group, titles: [] }] }), /no titles/)
  const note = { id: 'A-rule', summary: 'A rule', motivatedBy: 'A decision' }
  const read = (notes: unknown[]) => validateRuleNotes({ schemaVersion: 1, notes }, [note.id])
  assert.throws(() => read([]), /missing rule note/)
  assert.throws(() => read([{ ...note, id: 'A-other' }]), /unknown rule note/)
  assert.throws(() => read([note, note]), /duplicate/)
  assert.throws(() => read([{ ...note, kind: 'worker' }]), /unknown field/)
})
