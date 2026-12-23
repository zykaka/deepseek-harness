import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { deepseekDependencyClosure, workspaceDependencyNames } from '../scripts/main-process-dependencies.mjs'

const temporary: string[] = []

afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function project(dependencies: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-main-process-deps-'))
  temporary.push(root)
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'root', dependencies }))
  return root
}

function packageIn(modules: string, name: string, dependencies: Record<string, string> = {}): void {
  const directory = join(modules, name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ name, version: '1.0.0', dependencies }))
}

describe('main process workspace dependencies', () => {
  it('keeps only @deepseek-ai names from the manifest dependencies', () => {
    const root = project({
      '@deepseek-ai/dsh-api-gateway': 'workspace:*',
      'electron-updater': '^6.8.9',
      ws: '^8.21.3',
      '@deepseek-ai/cordis': 'workspace:~',
    })
    expect(workspaceDependencyNames(root)).toEqual(['@deepseek-ai/dsh-api-gateway', '@deepseek-ai/cordis'])
  })

  it('follows @deepseek-ai dependencies transitively and ignores registry ones', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-main-process-closure-'))
    temporary.push(root)
    const modules = join(root, 'node_modules')
    packageIn(modules, '@deepseek-ai/dsh-api-gateway', {
      '@deepseek-ai/dsh-typert-protocol': 'workspace:*',
      '@deepseek-ai/dsh-deque': 'workspace:*',
      ws: '^8.21.3',
    })
    packageIn(modules, '@deepseek-ai/dsh-typert-protocol', { '@deepseek-ai/dsh-brand': 'workspace:*' })
    packageIn(modules, '@deepseek-ai/dsh-deque')
    packageIn(modules, '@deepseek-ai/dsh-brand')
    packageIn(modules, 'ws')

    const closure = deepseekDependencyClosure(modules, ['@deepseek-ai/dsh-api-gateway'])
    expect([...closure].sort()).toEqual([
      '@deepseek-ai/dsh-api-gateway',
      '@deepseek-ai/dsh-brand',
      '@deepseek-ai/dsh-deque',
      '@deepseek-ai/dsh-typert-protocol',
    ])
  })

  it('skips roots and dependencies that are not installed', () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-main-process-missing-'))
    temporary.push(root)
    const modules = join(root, 'node_modules')
    packageIn(modules, '@deepseek-ai/cordis', { '@deepseek-ai/cosmokit': 'workspace:~' })

    expect([...deepseekDependencyClosure(modules, ['@deepseek-ai/cordis', '@deepseek-ai/absent'])]).toEqual(['@deepseek-ai/cordis'])
  })
})
