// Render a deployable configuration only from an owner-reviewed release tuple.
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export function releaseConfig(template, { account, origin, revision, node, dotnet, admission, publicAdmission = false }) {
  assert.match(account, /^[0-9a-f]{32}$/)
  const url = new URL(origin)
  assert.equal(url.origin, origin)
  assert.equal(url.protocol, 'https:')
  assert.match(url.host, /^library-demo\.[a-z0-9-]+\.workers\.dev$/)
  assert.match(revision, /^[0-9a-f]{40}$/)
  assert.ok(['open', 'closed'].includes(admission))
  assert.ok(admission === 'closed' || publicAdmission === true, 'public admission requires an approved image pair')
  assert.match(node, /^sha256:[0-9a-f]{64}$/)
  assert.match(dotnet, /^sha256:[0-9a-f]{64}$/)
  assert.notEqual(node, dotnet)
  const config = JSON.parse(template.replace(/^\s*\/\/.*$/gm, ''))
  config.account_id = account
  config.workers_dev = true
  config.vars = { DEMO_HOST: url.host, PILOT_OPEN: admission === 'open' ? 'yes' : 'no', RELEASE_SHA: revision }
  for (const [name, digest] of [['NodeSample', node], ['DotnetSample', dotnet]]) {
    const app = config.containers.find(item => item.class_name === name)
    const repo = name === 'NodeSample' ? 'library-node' : 'library-dotnet'
    app.image = `registry.cloudflare.com/${account}/${repo}@${digest}`
  }
  return config
}

if (import.meta.main) {
  const [output, account, origin, revision, node, dotnet, admission, publicAdmission] = process.argv.slice(2)
  const config = releaseConfig(readFileSync(new URL('./wrangler.example.jsonc', import.meta.url), 'utf8'), { account, origin, revision, node, dotnet, admission, publicAdmission: publicAdmission === 'true' })
  mkdirSync(output)
  for (const file of ['worker.mjs', 'gateway.mjs', 'container.mjs', 'admission.mjs']) copyFileSync(new URL(file, import.meta.url), path.join(output, file))
  const assets = path.join(output, 'release-assets')
  mkdirSync(assets)
  for (const file of ['live-hold.html', 'duplicate-hold.html']) copyFileSync(new URL('../' + file, import.meta.url), path.join(assets, file))
  writeFileSync(path.join(output, 'wrangler.json'), JSON.stringify(config, null, 2))
}
