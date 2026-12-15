#!/usr/bin/env node
// 从当前安装的 harness 找到官方模型设置界面，一键重建 lib/client.js。
//
// 用法: node scripts/update-from-harness.mjs [官方 client.js] [输出 client.js]
// 不传参数时自动在 `npm root -g` 下找 @deepseek-ai/dsh 自带的客户端副本。
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const [argBaseline, argOut] = process.argv.slice(2)

function findBaseline() {
  const rel = path.join('@deepseek-ai', 'dsh-client-ui-settings-models', 'lib', 'client.js')
  const candidates = []
  try {
    const npmRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
    candidates.push(path.join(npmRoot, '@deepseek-ai', 'dsh', 'node_modules', rel))
    candidates.push(path.join(npmRoot, rel))
  } catch {
    // npm 不可用时继续试常见位置
  }
  candidates.push(
    path.join(root, 'node_modules', rel),
    path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', rel),
  )
  return candidates.find((file) => fs.existsSync(file))
}

const baseline = argBaseline ? path.resolve(argBaseline) : findBaseline()
if (!baseline) {
  console.error('找不到官方 @deepseek-ai/dsh-client-ui-settings-models/lib/client.js，请把路径作为第一个参数传入')
  process.exit(1)
}
if (!fs.existsSync(baseline)) {
  console.error(`官方客户端不存在: ${baseline}`)
  process.exit(1)
}

const out = argOut ? path.resolve(argOut) : path.join(root, 'lib', 'client.js')
console.log(`基线: ${baseline}`)
console.log(`输出: ${out}`)

const rebuilt = spawnSync(process.execPath, [path.join(root, 'scripts', 'rebuild-client.mjs'), baseline, out], {
  stdio: 'inherit',
})
if (rebuilt.status !== 0) process.exit(rebuilt.status ?? 1)

const check = spawnSync(process.execPath, ['--check', out], { stdio: 'inherit' })
process.exit(check.status ?? 1)
