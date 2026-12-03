// Exercise the four patron policies against their own production tests in a disposable copy.
import { chmodSync, cpSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { run } from 'node:test'

const mutations = [
  ['S4/F1:', "book.bookType === 'Restricted'", "book.bookType === 'Circulating'"],
  ['S6:', 'patron.holds.length >= MAXIMUM_HOLDS', 'patron.holds.length > MAXIMUM_HOLDS'],
  ['S7:', 'atBranch.length >= 2', 'atBranch.length > 2'],
  ['S9:', "patron.patronType === 'Regular' && till === null", "patron.patronType === 'Regular' && till !== null"],
]

export async function checkPolicyResult(events, scenario, mutant) {
  let matches = 0
  for await (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue
    const targeted = data.name.startsWith(scenario) && !data.skip && !data.todo
    if (targeted) matches++
    if (type === 'test:fail') {
      if (mutant && targeted && data.details.error?.cause?.code === 'ERR_ASSERTION') continue
      throw new Error('G7: unexpected failure in ' + data.name, { cause: data.details.error })
    }
    if (mutant && targeted) throw new Error('G7: policy mutant survived ' + data.name)
  }
  if (matches !== 1) throw new Error('G7: expected one active test for ' + scenario + ', saw ' + matches)
}

function runPolicyTest(file, scenario, mutant) {
  const events = run({ files: [file], testNamePatterns: ['^' + scenario], execArgv: ['--disallow-code-generation-from-strings'] })
  return checkPolicyResult(events, scenario, mutant)
}

if (import.meta.main) {
  const scratch = mkdtempSync(path.join(tmpdir(), 'library-policy-'))
  try {
    cpSync('apps/node', scratch, { recursive: true, filter(file) {
      if (lstatSync(file).isSymbolicLink()) throw new Error('G7: refusing to copy a source symlink: ' + file)
      return true
    } })
    cpSync('package.json', path.join(scratch, 'package.json'))
    const domain = path.join(scratch, 'src/lending/patron/domain/patron.ts')
    const suite = path.join(scratch, 'test/lending/patron.test.ts')
    chmodSync(domain, 0o600)
    const original = readFileSync(domain, 'utf8')
    for (const [scenario, before, after] of mutations) {
      if (original.split(before).length !== 2) throw new Error('G7: expected one mutation site for ' + scenario)
      writeFileSync(domain, original)
      await runPolicyTest(suite, scenario, false)
      writeFileSync(domain, original.replace(before, after))
      await runPolicyTest(suite, scenario, true)
      console.log('G7: policy mutant killed by ' + scenario)
    }
  } catch (error) {
    console.error(error)
    process.exitCode = 1
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
