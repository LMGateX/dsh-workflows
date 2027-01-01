import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'
import ts from 'typescript'
import { validatePackagePolicy } from '../verify-package.mjs'

const switches = new Set(['DSH_MATTPOCOCK_BUNDLE_ROOT', 'DSH_CONTROLS_CLIENT_BUNDLE'])
const archive = 'DSH_CONTROLS_TARBALL'

// Follow the suites' own fixture imports (including conditional import()), not
// comments, embedded worker programs or test names. Installed Web workers receive
// their bundle explicitly, not from the test process's package switches.
function inputs(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const imports = [], keys = []
  function visit(node) {
    const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
      : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : null
    if (specifier && ts.isStringLiteralLike(specifier) && specifier.text.startsWith('.') && specifier.text.endsWith('.mjs')) {
      const path = join(dirname(file), specifier.text)
      if (path.startsWith('tests/')) imports.push(path)
      // Some unit tests read the upgrade worker's version but never install it.
      if (path === 'tests/fixtures/skill-loader-web/switch.mjs' && node.importClause?.namedBindings?.elements
        ?.some(item => (item.propertyName ?? item.name).text === 'archive')) keys.push(archive)
    }
    let key
    if (ts.isPropertyAccessExpression(node)) key = node.name.text
    if (ts.isElementAccessExpression(node)) key = node.argumentExpression.text
    if (ts.isBindingElement(node)) key = (node.propertyName ?? node.name).text
    if (switches.has(key)) keys.push(key)
    if (file.endsWith('.test.mjs') && (key === archive || key === 'DSH_CONTROLS_TARBALL_SHA256')) keys.push(archive)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { imports, keys }
}

export function releaseJobs(jobs) {
  const modules = new Map()
  return jobs.flatMap(job => {
    const seen = new Set([job.file]), keys = new Set()
    for (const path of seen) {
      if (!modules.has(path)) modules.set(path, inputs(path))
      const module = modules.get(path)
      for (const dependency of module.imports) seen.add(dependency)
      for (const key of module.keys) keys.add(key)
    }
    const fromArchive = keys.delete(archive)
    assert.ok(!fromArchive || !keys.size, `Separate archive and package-switch tests: ${job.file}`)
    const base = { ...job, mode: fromArchive ? 'archive' : 'source' }
    if (!keys.size) return [base]
    return [base, { ...job, name: `[package] ${job.name}`, mode: 'package', inputs: [...keys].sort() }]
  })
}

// The release driver verifies the full inventory before invoking us. Bind both
// package switches to these same pinned bytes, never an ambient extraction.
export function prepareRelease(dir) {
  for (const key of switches) assert.ok(!(key in process.env), `Unset ${key} before --release`)
  const path = process.env.DSH_CONTROLS_TARBALL, sha256 = process.env.DSH_CONTROLS_TARBALL_SHA256?.toLowerCase()
  assert.ok(path && isAbsolute(path), 'Set DSH_CONTROLS_TARBALL to the absolute release archive')
  assert.match(sha256 ?? '', /^[0-9a-f]{64}$/, 'Set DSH_CONTROLS_TARBALL_SHA256')
  const stat = lstatSync(path)
  assert.ok(stat.isFile() && !(stat.mode & 0o222), 'Expected a read-only release archive')
  const bytes = readFileSync(path)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, 'Release archive checksum mismatch')
  execFileSync('tar', ['-xzf', '-', '-C', dir, '--no-same-owner', '--no-same-permissions'], { input: bytes })
  const root = join(dir, 'package')
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  validatePackagePolicy(manifest)
  // Workers use native ESM resolution, not the fixture’s in-process loader hooks.
  // Mirror the installed dependency next to (never inside) the extracted package.
  const yaml = realpathSync('node_modules/yaml')
  assert.equal(JSON.parse(readFileSync(join(yaml, 'package.json'), 'utf8')).version, manifest.dependencies.yaml)
  mkdirSync(join(dir, 'node_modules'))
  symlinkSync(yaml, join(dir, 'node_modules/yaml'), 'dir')
  return { sha256, env: { DSH_MATTPOCOCK_BUNDLE_ROOT: root, DSH_CONTROLS_CLIENT_BUNDLE: join(root, 'lib/client.js') } }
}
