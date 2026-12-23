/**
 * Workspace packages the packaged main process imports.
 *
 * electron-builder's production collector resolves `workspace:` specifiers against the registry,
 * which ships a stale `@deepseek-ai/*` copy next to `lib/main.js`. The Desktop runtime project that
 * `prepare-dsh` installs under `dsh/node_modules` holds the exact workspace versions with their
 * whole dependency closure, so the collector's `@deepseek-ai` output is replaced by that tree.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Collect the `@deepseek-ai` packages one main-process dependency closure needs.
 * @param {string} modules - Installed `node_modules` directory holding real package directories.
 * @param {readonly string[]} roots - Package names whose closure to collect.
 * @returns {Set<string>} Package names under `@deepseek-ai/`, including the roots that resolve.
 */
export function deepseekDependencyClosure(modules, roots) {
  const collected = new Set()
  const pending = [...roots]
  while (pending.length > 0) {
    const name = pending.pop()
    if (collected.has(name)) continue
    const manifest = join(modules, name, 'package.json')
    if (!existsSync(manifest)) continue
    collected.add(name)
    const { dependencies = {} } = JSON.parse(readFileSync(manifest, 'utf8'))
    for (const dependency of Object.keys(dependencies)) {
      if (dependency.startsWith('@deepseek-ai/')) pending.push(dependency)
    }
  }
  return collected
}

/**
 * Names in one manifest's `dependencies` that are workspace packages.
 * @param {string} appRoot - Directory holding `package.json`.
 * @returns {string[]} `@deepseek-ai/*` dependency names.
 */
export function workspaceDependencyNames(appRoot) {
  const { dependencies = {} } = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8'))
  return Object.keys(dependencies).filter(name => name.startsWith('@deepseek-ai/'))
}
