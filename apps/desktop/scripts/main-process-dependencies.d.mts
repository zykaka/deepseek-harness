/**
 * Collect the `@deepseek-ai` packages one main-process dependency closure needs.
 * @param modules - Installed `node_modules` directory holding real package directories.
 * @param roots - Package names whose closure to collect.
 * @returns Package names under `@deepseek-ai/`, including the roots that resolve.
 */
export function deepseekDependencyClosure(modules: string, roots: readonly string[]): Set<string>

/**
 * Names in one manifest's `dependencies` that are workspace packages.
 * @param appRoot - Directory holding `package.json`.
 * @returns `@deepseek-ai/*` dependency names.
 */
export function workspaceDependencyNames(appRoot: string): string[]
