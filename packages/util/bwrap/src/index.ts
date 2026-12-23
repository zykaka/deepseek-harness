/**
 * Bubblewrap (`bwrap`) argument builders and stderr diagnostics for running a
 * command under one file-effect {@link SandboxPolicy}.
 *
 * @module @deepseek-ai/dsh-util-bwrap
 */

import { workspaceWritableRoots } from '@deepseek-ai/dsh-sandbox'
import type { RunnerFailureRule, SandboxPolicy } from '@deepseek-ai/dsh-sandbox'
import { isAbsolute, resolve } from 'node:path'

/** The Bubblewrap executable, resolved through `PATH`. */
const BWRAP_PROGRAM = 'bwrap'

/**
 * Sandbox-visible mount point for an AppImage runtime whose FUSE mount lives
 * under `/tmp`, where the workspace-write profile mounts an ephemeral `/tmp`.
 */
export const APPIMAGE_SANDBOX_ROOT = '/dev/dsh-app'

/**
 * The AppImage mount root hidden by `--tmpfs /tmp`, if any. The AppImage
 * runtime exports `APPDIR`; only a root beneath `/tmp` is covered by the mount.
 */
function maskedAppImageRoot(environment: NodeJS.ProcessEnv): string | undefined {
  const appDir = environment.APPDIR
  if (appDir === undefined || appDir.length === 0 || !isAbsolute(appDir)) return undefined
  const root = resolve(appDir)
  return root.startsWith('/tmp/') ? root : undefined
}

/**
 * Map host argv entries rooted under an AppImage mount beneath `/tmp` to the
 * sandbox-visible {@link APPIMAGE_SANDBOX_ROOT}. Non-path arguments and paths
 * outside that mount pass through unchanged.
 * @param argv - command argv about to run under bwrap.
 * @param environment - process environment carrying the AppImage `APPDIR`.
 * @returns argv with AppImage-rooted paths remapped for the sandbox.
 */
export function appImageSandboxArgv(
  argv: readonly string[],
  environment: NodeJS.ProcessEnv = process.env,
): string[] {
  const root = maskedAppImageRoot(environment)
  if (root === undefined) return [...argv]
  const prefix = `${root}/`
  return argv.map((arg) => {
    if (arg === root) return APPIMAGE_SANDBOX_ROOT
    if (arg.startsWith(prefix)) return `${APPIMAGE_SANDBOX_ROOT}${arg.slice(root.length)}`
    return arg
  })
}

/**
 * Case-insensitive stderr substrings produced by a file effect that the
 * profile's read-only binds deny (the `EROFS` text).
 */
export const BWRAP_DENIAL_SIGNATURES: readonly string[] = ['read-only file system']

/**
 * Bubblewrap's fatal diagnostic prefix. The rule has no exit-code gate because
 * Bubblewrap does not reserve an exit status for its own failures.
 */
export const BWRAP_RUNNER_FAILURE_RULES: readonly RunnerFailureRule[] = [{ fatalSignatures: ['bwrap: '] }]

/**
 * Build the Bubblewrap profile arguments for one file-effect policy: a
 * read-only host root, a fresh `/dev`, and `/proc` from a private PID
 * namespace, with the sandbox ending when its parent exits. `workspace-write`
 * adds an ephemeral `/tmp` and a writable bind for each canonical
 * workspace-owned root.
 * @param policy - file-effect policy to express as Bubblewrap mounts.
 * @param environment - process environment carrying the AppImage `APPDIR`.
 * @returns profile arguments before the trailing `--` separator and command argv.
 * @throws {SandboxInvalidRootError} A `workspace-write` extra root cannot be
 *   inspected, is not a directory, or uses a symlink.
 */
export function bwrapProfileArgs(policy: SandboxPolicy, environment: NodeJS.ProcessEnv = process.env): string[] {
  const args = ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-pid', '--proc', '/proc', '--die-with-parent']
  const appImageRoot = maskedAppImageRoot(environment)
  // Bind before an ephemeral /tmp or that mount would hide the AppImage tree.
  if (appImageRoot !== undefined) args.push('--ro-bind', appImageRoot, APPIMAGE_SANDBOX_ROOT)
  if (policy.mode === 'workspace-write') {
    args.push('--tmpfs', '/tmp')
    for (const root of workspaceWritableRoots(policy)) args.push('--bind', root, root)
  }
  return args
}

/**
 * Build the Bubblewrap runner invocation for one file-effect policy.
 * @param policy - file-effect policy to express as Bubblewrap mounts.
 * @param environment - process environment carrying the AppImage `APPDIR`.
 * @returns the `bwrap` program and {@link bwrapProfileArgs}, before the
 *   trailing `--` separator and command argv.
 * @throws {SandboxInvalidRootError} A `workspace-write` extra root cannot be
 *   inspected, is not a directory, or uses a symlink.
 */
export function bwrapRunnerArgv(policy: SandboxPolicy, environment: NodeJS.ProcessEnv = process.env): string[] {
  return [BWRAP_PROGRAM, ...bwrapProfileArgs(policy, environment)]
}
