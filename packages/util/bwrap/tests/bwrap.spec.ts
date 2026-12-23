/**
 * Bubblewrap profile, runner argv, and diagnostic constants. The cases check
 * argument arrays only; `packages/sandbox/sandbox-local/tests/bwrap.e2e.ts`
 * runs the profile under a real `bwrap`.
 */

import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SandboxInvalidRootError } from '@deepseek-ai/dsh-sandbox'
import type { SandboxPolicy } from '@deepseek-ai/dsh-sandbox'
import {
  APPIMAGE_SANDBOX_ROOT,
  BWRAP_DENIAL_SIGNATURES,
  BWRAP_RUNNER_FAILURE_RULES,
  appImageSandboxArgv,
  bwrapProfileArgs,
  bwrapRunnerArgv,
} from '@deepseek-ai/dsh-util-bwrap'

const RO: SandboxPolicy = { mode: 'read-only', workspaceRoot: '/ws' }
const WW: SandboxPolicy = { mode: 'workspace-write', workspaceRoot: '/ws' }
/** A process environment without AppImage state, independent of the test host. */
const NO_APPIMAGE = {}

/** The read-only base every profile starts with. */
const BASE = ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-pid', '--proc', '/proc', '--die-with-parent']

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** Create a temp directory removed after the test, returned as spelled by `mkdtemp`. */
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

describe('bwrapProfileArgs', () => {
  it('read-only: whole tree read-only with fresh /dev and private PID-scoped /proc, no writable mounts', () => {
    expect(bwrapProfileArgs(RO, NO_APPIMAGE)).toEqual(BASE)
  })

  it('read-only ignores explicit extra roots without inspecting them', () => {
    expect(bwrapProfileArgs({ ...RO, additionalWritableRoots: ['/absent-extra'] }, NO_APPIMAGE)).toEqual(BASE)
  })

  it('workspace-write adds an ephemeral /tmp and rebinds a missing workspace root as spelled', () => {
    expect(bwrapProfileArgs(WW, NO_APPIMAGE)).toEqual([...BASE, '--tmpfs', '/tmp', '--bind', '/ws', '/ws'])
  })

  it('workspace-write binds the canonical workspace and each explicit extra root after the /tmp mount', () => {
    const ws = tempDir('dsh-bwrap-ws-')
    const extra = realpathSync.native(tempDir('dsh-bwrap-extra-'))
    const realWs = realpathSync.native(ws)
    expect(bwrapProfileArgs({ mode: 'workspace-write', workspaceRoot: ws, additionalWritableRoots: [extra] }, NO_APPIMAGE)).toEqual([
      ...BASE, '--tmpfs', '/tmp', '--bind', realWs, realWs, '--bind', extra, extra,
    ])
  })

  it('workspace-write binds a workspace under the temp directory once, even when it is also an extra root', () => {
    const ws = realpathSync.native(tempDir('dsh-bwrap-temp-ws-'))
    expect(bwrapProfileArgs({ mode: 'workspace-write', workspaceRoot: ws, additionalWritableRoots: [ws] }, NO_APPIMAGE)).toEqual([
      ...BASE, '--tmpfs', '/tmp', '--bind', ws, ws,
    ])
  })

  it('workspace-write rejects an extra root that is not a directory', () => {
    const file = join(tempDir('dsh-bwrap-file-'), 'file.txt')
    writeFileSync(file, 'file')
    expect(() => bwrapProfileArgs({ ...WW, additionalWritableRoots: [file] }, NO_APPIMAGE)).toThrow(SandboxInvalidRootError)
  })

  it('exposes an AppImage mount under /tmp before the ephemeral /tmp mount', () => {
    const environment = { APPDIR: '/tmp/.mount_dsh/' }
    expect(bwrapProfileArgs(RO, environment)).toEqual([
      ...BASE, '--ro-bind', '/tmp/.mount_dsh', APPIMAGE_SANDBOX_ROOT,
    ])
    expect(bwrapProfileArgs(WW, environment)).toEqual([
      ...BASE, '--ro-bind', '/tmp/.mount_dsh', APPIMAGE_SANDBOX_ROOT, '--tmpfs', '/tmp', '--bind', '/ws', '/ws',
    ])
  })

  it.each([undefined, '', 'relative/app', '/tmp', '/opt/dsh-app'])(
    'does not add an AppImage bind for APPDIR %j',
    (APPDIR) => {
      const environment = APPDIR === undefined ? {} : { APPDIR }
      expect(bwrapProfileArgs(WW, environment)).toEqual([...BASE, '--tmpfs', '/tmp', '--bind', '/ws', '/ws'])
    },
  )
})

describe('bwrapRunnerArgv', () => {
  it.each([RO, WW])('prefixes the $mode profile with the bwrap program', (policy) => {
    expect(bwrapRunnerArgv(policy, NO_APPIMAGE)).toEqual(['bwrap', ...bwrapProfileArgs(policy, NO_APPIMAGE)])
  })

  it('passes the AppImage environment through to the profile', () => {
    const environment = { APPDIR: '/tmp/.mount_dsh' }
    expect(bwrapRunnerArgv(WW, environment)).toEqual(['bwrap', ...bwrapProfileArgs(WW, environment)])
  })
})

describe('appImageSandboxArgv', () => {
  const environment = { APPDIR: '/tmp/.mount_dsh' }

  it('maps the AppImage root and paths beneath it to the sandbox mount', () => {
    expect(appImageSandboxArgv([
      '/tmp/.mount_dsh/deepseek-harness',
      '--experimental-vm-modules',
      '/tmp/.mount_dsh/resources/app.asar/dsh/bootstrap.js',
      '/tmp/.mount_dsh-other/file',
      '/home/me/project/file',
    ], environment)).toEqual([
      '/dev/dsh-app/deepseek-harness',
      '--experimental-vm-modules',
      '/dev/dsh-app/resources/app.asar/dsh/bootstrap.js',
      '/tmp/.mount_dsh-other/file',
      '/home/me/project/file',
    ])
    expect(appImageSandboxArgv(['/tmp/.mount_dsh'], environment)).toEqual(['/dev/dsh-app'])
  })

  it('leaves argv unchanged when the process is not an AppImage runtime under /tmp', () => {
    const argv = ['/tmp/.mount_dsh/deepseek-harness', '/home/me/project']
    expect(appImageSandboxArgv(argv, {})).toEqual(argv)
    expect(appImageSandboxArgv(argv, { APPDIR: '/opt/dsh-app' })).toEqual(argv)
  })
})

describe('diagnostic constants', () => {
  it('names the EROFS text of a write denied by the read-only binds', () => {
    expect(BWRAP_DENIAL_SIGNATURES).toEqual(['read-only file system'])
  })

  it('identifies a bwrap failure by its fatal prefix on any nonzero exit', () => {
    expect(BWRAP_RUNNER_FAILURE_RULES).toEqual([{ fatalSignatures: ['bwrap: '] }])
  })
})
