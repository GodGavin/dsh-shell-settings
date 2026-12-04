/**
 * Shell settings — Host half.
 *
 * Two jobs:
 *
 * 1. Report what the local shell actually is: which executor owns `ctx.shell`,
 *    which executable it resolved to, and every candidate the machine offers.
 *    DSH answers none of these, and its own detection misses a PowerShell
 *    installed under a non-standard directory name.
 * 2. Change it. `ctx.shell` is a singleton whose provider is chosen by the
 *    profile patch, so switching executors means editing that patch's two
 *    `disabled` flags. `configEditor` cannot do this — it writes only `config`
 *    and never touches `disabled` — so the edit is made here, comment-preserving
 *    and atomic, and the Host's own file watcher performs the reload.
 *
 * @module @godgavin/dsh-shell-settings
 */

import { readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { parseDocument } from 'yaml'

export const name = 'shell-settings'
/** `webServer` is the route table this page answers on. */
export const inject = ['webServer', 'subprocess']

const BASE = '/plugins/dsh-shell-settings'
const STATE_PATH = `${BASE}/state`
const APPLY_PATH = `${BASE}/apply`
const VALIDATE_PATH = `${BASE}/validate`

const EXECUTORS = {
  bash: { row: 'bash-sandbox', name: '@deepseek-ai/dsh-bash-sandbox' },
  pwsh: { row: 'pwsh-sandbox', name: '@deepseek-ai/dsh-pwsh-sandbox' },
} as const

interface ShellCandidate {
  /** Executable family, as the selector groups them. */
  kind: 'pwsh7' | 'powershell' | 'bash' | 'sh' | 'zsh' | 'fish' | 'cmd' | 'wsl-bash' | 'custom'
  path: string
  source: 'configured' | 'path' | 'known-dir'
  exists: boolean
  runnable: boolean | 'unprobed'
  /** True only for the families that can actually own `ctx.shell`. */
  switchable: boolean
  /** Why this candidate is a poor or unusable choice, when it is. */
  warning?: string
  detail?: string
}

interface RowState {
  present: boolean
  disabled: boolean
  pwshPath?: string
}

interface ShellState {
  executor: string
  family: 'bash' | 'pwsh' | 'unknown'
  resolvedPath: string | null
  resolvedFrom: 'config' | 'detected' | 'path-lookup' | 'literal-fallback' | 'unknown'
  permissionMode: string
  expectedUsable: boolean
  candidates: ShellCandidate[]
  rows: Record<string, RowState>
  profilePatch: string
  /** Families whose executable path this plugin can actually write. */
  configurablePaths: string[]
  probeError?: string
}

/* ------------------------------- utilities -------------------------------- */

function send(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return {}
  }
}

const fileExists = (path: string): Promise<boolean> =>
  stat(path).then(info => info.isFile(), () => false)

/* -------------------------------- profile --------------------------------- */

interface ProfileContext {
  dir?: string
  patchPath?: string
}

function profilePatchPath(ctx: any): string {
  const profile = ctx.get?.('profileContext') as ProfileContext | undefined
  if (typeof profile?.patchPath === 'string' && profile.patchPath !== '') return profile.patchPath
  if (typeof profile?.dir === 'string' && profile.dir !== '') return join(profile.dir, 'cordis.patch.yml')
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  return join(home, 'profiles', process.env.DSH_PROFILE ?? 'desktop', 'cordis.patch.yml')
}

/* ------------------------------- detection -------------------------------- */


/**
 * Every shell this machine actually has.
 *
 * The list is wider than the two families that can own ctx.shell, because a user
 * comparing executors needs to see the whole landscape - including the two traps
 * that cost real debugging time here:
 *
 * - %SystemRoot%\System32\bash.exe is the WSL launcher, not a shell. A bare
 *   "bash" on Windows can resolve to it, which is why DSH disables tool-bash on
 *   win32.
 * - Windows PowerShell can live under a non-standard sibling of v1.0, which DSH's
 *   own detector never looks at.
 */
async function allCandidates(subprocess: any, configured: string | undefined): Promise<ShellCandidate[]> {
  const out: ShellCandidate[] = []
  const add = async (
    path: string,
    kind: ShellCandidate['kind'],
    source: ShellCandidate['source'],
    switchable: boolean,
    warning?: string,
  ) => {
    if (path === '') return
    if (out.some(item => item.path.toLowerCase() === path.toLowerCase())) return
    const exists = await fileExists(path)
    if (!exists && source === 'path') return
    out.push({
      kind,
      path,
      source,
      exists,
      runnable: 'unprobed',
      switchable,
      ...(warning === undefined ? {} : { warning }),
    })
  }

  // PowerShell and Git Bash are the two families that can own ctx.shell.
  if (configured !== undefined && configured !== '') {
    await add(configured, 'custom', 'configured', true)
  }
  const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files'
  await add(join(programFiles, 'PowerShell', '7', 'pwsh.exe'), 'pwsh7', 'known-dir', true)
  for (const entry of (process.env.PATH ?? '').split(';')) {
    const trimmed = entry.trim().replace(/^"|"$/g, '')
    if (trimmed === '') continue
    await add(join(trimmed, 'pwsh.exe'), 'pwsh7', 'path', true)
  }

  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
  const psRoot = join(systemRoot, 'System32', 'WindowsPowerShell')
  const psDirs = await readdir(psRoot, { withFileTypes: true }).catch(() => [])
  for (const dir of psDirs) {
    if (!dir.isDirectory()) continue
    // A sibling other than v1.0 is exactly what DSH's own probe misses; naming it
    // saves the user from wondering why detection reported nothing.
    const warning = dir.name === 'v1.0'
      ? undefined
      : 'DSH built-in detection only probes v1.0; this directory is why it reports nothing'
    await add(join(psRoot, dir.name, 'powershell.exe'), 'powershell', 'known-dir', true, warning)
  }

  // Git Bash, resolved the way DSH itself resolves it.
  let bashPath: string | undefined
  try {
    const value = await subprocess?.resolveExecutable?.('bash')
    if (typeof value === 'string' && value !== '') bashPath = value
  } catch {
    /* fall through to the well-known locations */
  }
  if (bashPath === undefined) {
    const local = join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Git', 'usr', 'bin', 'bash.exe')
    if (await fileExists(local)) bashPath = local
  }
  if (bashPath === undefined) {
    const common = 'C:\\Program Files\\Git\\usr\\bin\\bash.exe'
    if (await fileExists(common)) bashPath = common
  }
  if (bashPath !== undefined) await add(bashPath, 'bash', 'path', true)

  // Everything below is shown for reference. None of it can own ctx.shell.
  const localAppData = process.env.LOCALAPPDATA ?? ''
  const reference: Array<[string, ShellCandidate['kind'], string | undefined]> = [
    [join(localAppData, 'Programs', 'Git', 'usr', 'bin', 'sh.exe'), 'sh', undefined],
    [
      join(systemRoot, 'System32', 'cmd.exe'),
      'cmd',
      'Windows command interpreter; DSH never uses it for agent commands',
    ],
    [
      join(systemRoot, 'System32', 'bash.exe'),
      'wsl-bash',
      'The WSL launcher, not a shell. A bare "bash" on Windows can resolve to it, which is why DSH disables tool-bash on win32.',
    ],
  ]
  for (const [path, kind, warning] of reference) {
    if (await fileExists(path)) await add(path, kind, 'known-dir', false, warning)
  }
  for (const name of ['zsh', 'fish'] as const) {
    try {
      const resolved = await subprocess?.resolveExecutable?.(name)
      if (typeof resolved === 'string' && resolved !== '') await add(resolved, name, 'path', false)
    } catch {
      /* not installed */
    }
  }

  return out
}

function currentExecutor(ctx: any): string {
  const shell = ctx.get?.('shell') as { constructor?: { name?: string } } | undefined
  return shell === undefined ? 'none' : (shell.constructor?.name ?? 'unknown')
}

function familyOf(executor: string): 'bash' | 'pwsh' | 'unknown' {
  const lower = executor.toLowerCase()
  if (lower.includes('bash')) return 'bash'
  if (lower.includes('pwsh') || lower.includes('powershell')) return 'pwsh'
  return 'unknown'
}

/**
 * The deployment's default sandbox mode.
 *
 * `sandboxPolicy.resolve()` with no request reports `defaultMode` — a session
 * may override it per turn, but the deployment default is what decides whether a
 * freshly started session can launch a child process at all, and that is what
 * this page warns about.
 */
function permissionMode(ctx: any): string {
  const policy = ctx.get?.('sandboxPolicy') as { resolve?: (request?: unknown) => { mode?: unknown } } | undefined
  if (typeof policy?.resolve === 'function') {
    try {
      const resolved = policy.resolve()
      if (typeof resolved?.mode === 'string') return resolved.mode
    } catch {
      /* fall through */
    }
  }
  return process.env.DSH_PERMISSION_MODE ?? 'unknown'
}

/* --------------------------------- patch ---------------------------------- */

interface PatchRow {
  id?: unknown
  name?: unknown
  disabled?: unknown
  config?: unknown
}

function parseRows(text: string): PatchRow[] {
  const value = parseDocument(text).toJS() as unknown
  return Array.isArray(value) ? (value as PatchRow[]) : []
}

function inspectRows(text: string): Record<string, RowState> {
  const rows = parseRows(text)
  const out: Record<string, RowState> = {}
  for (const [family, spec] of Object.entries(EXECUTORS)) {
    const row = rows.find(candidate => candidate.id === spec.row)
    const config = (row?.config ?? {}) as Record<string, unknown>
    out[family] = {
      present: row !== undefined,
      disabled: row?.disabled === true,
      ...(typeof config.pwshPath === 'string' ? { pwshPath: config.pwshPath } : {}),
    }
  }
  return out
}

/**
 * Set both executor rows in one document edit.
 *
 * Two invariants make the resulting hot reload survivable, and both were learned
 * the hard way against a live Host:
 *
 * 1. **One write.** `ctx.shell` is a singleton. A two-step edit exposes a state
 *    with both providers enabled, and the second one to register throws
 *    `service "shell" has been registered`, aborting the whole reconciliation.
 * 2. **Enabled row first.** The Loader builds rows top to bottom. If the row that
 *    must start is below the row being replaced, the replacement is constructed
 *    while the old provider still holds `shell` — the same collision, from the
 *    other direction. Moving the winning row above the losing one makes the
 *    reload succeed without a restart.
 */
function rewritePatch(text: string, enable: 'bash' | 'pwsh', pwshPath: string | null | undefined): string {
  const document = parseDocument(text, {
    customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: (value: string) => value }],
  })
  if (document.errors.length > 0) throw document.errors[0]!
  const contents = document.contents as unknown as { items?: unknown[] } | null
  if (contents === null || !Array.isArray(contents.items)) {
    throw new Error('profile patch is not a YAML sequence')
  }
  const items = contents.items as any[]
  const indexOf = (id: string): number =>
    items.findIndex((item, index) => document.getIn([index, 'id']) === id && document.getIn([index, 'insert']) === undefined)

  for (const [family, spec] of Object.entries(EXECUTORS)) {
    const wanted = family !== enable
    let index = indexOf(spec.row)
    if (index < 0) {
      // A missing row must carry the package name: a mismatched name makes the
      // Host skip the row entirely, silently.
      document.add({ id: spec.row, name: spec.name, disabled: wanted })
      index = indexOf(spec.row)
    } else {
      document.setIn([index, 'disabled'], wanted)
      const current = document.getIn([index, 'name'])
      if (typeof current !== 'string' || current === '') document.setIn([index, 'name'], spec.name)
    }
    if (family === 'pwsh' && pwshPath !== undefined) {
      if (pwshPath === null || pwshPath === '') document.deleteIn([index, 'config', 'pwshPath'])
      else document.setIn([index, 'config', 'pwshPath'], pwshPath)
    }
  }

  // Enabled row first: the Loader constructs in document order, so the provider
  // that must survive has to be built before the one it replaces.
  const winner = indexOf(EXECUTORS[enable].row)
  const loserRow = enable === 'pwsh' ? EXECUTORS.bash.row : EXECUTORS.pwsh.row
  const loser = indexOf(loserRow)
  if (winner > loser && loser >= 0) {
    const moved = items.splice(winner, 1)
    items.splice(loser, 0, ...moved)
  }

  return String(document)
}

/** Write through a temporary file so an interrupted write cannot half-truncate. */
async function atomicWrite(path: string, text: string): Promise<void> {
  const temp = `${path}.tmp-${String(process.pid)}`
  await writeFile(temp, text, { encoding: 'utf8', mode: 0o600 })
  await rename(temp, path)
}

/* --------------------------------- routes --------------------------------- */

async function buildState(ctx: any): Promise<ShellState> {
  const patch = profilePatchPath(ctx)
  const executor = currentExecutor(ctx)
  const family = familyOf(executor)

  let text = ''
  let probeError: string | undefined
  try {
    text = await readFile(patch, 'utf8')
  } catch (error) {
    probeError = `cannot read ${patch}: ${error instanceof Error ? error.message : String(error)}`
  }

  const rows = probeError === undefined ? inspectRows(text) : {}
  const configured = rows.pwsh?.pwshPath
  // Both families are scanned: a user comparing executors needs to see what the
  // other side would offer, not only the one currently active.
  const candidates = await allCandidates(ctx.get?.('subprocess'), configured)
  const preferred = candidates.find(candidate => candidate.exists)
  const activePreferred = candidates.find(
    candidate => candidate.exists
      && candidate.switchable
      && (family === 'bash' ? candidate.kind === 'bash' : candidate.kind !== 'bash'),
  )
  const mode = permissionMode(ctx)

  return {
    executor,
    family,
    resolvedPath: family === 'pwsh' ? (configured ?? activePreferred?.path ?? null) : (activePreferred?.path ?? null),
    resolvedFrom: family === 'pwsh' && configured !== undefined
      ? 'config'
      : activePreferred === undefined ? 'literal-fallback' : 'path-lookup',
    permissionMode: mode,
    expectedUsable: mode === 'danger-full-access',
    candidates,
    rows,
    profilePatch: patch,
    // dsh-bash-local hard-codes its argv to the literal `bash`, so no path can be
    // configured for it. Stated as data rather than left for the UI to infer.
    configurablePaths: ['pwsh'],
    ...(probeError === undefined ? {} : { probeError }),
  }
}

export function apply(ctx: any): void {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: STATE_PATH,
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'GET') return send(res, 405, { error: 'method not allowed' })
      try {
        send(res, 200, await buildState(ctx))
      } catch (error) {
        send(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }), 'dsh-shell-settings: state route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: VALIDATE_PATH,
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
      const body = (await readBody(req)) as { path?: unknown }
      const path = typeof body.path === 'string' ? body.path.trim() : ''
      if (path === '') return send(res, 200, { ok: false, reason: 'empty path' })
      send(res, 200, (await fileExists(path)) ? { ok: true } : { ok: false, reason: 'file does not exist' })
    },
  }), 'dsh-shell-settings: validate route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: APPLY_PATH,
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' })
      const body = (await readBody(req)) as { enable?: unknown; pwshPath?: unknown }
      const enable = body.enable
      if (enable !== 'bash' && enable !== 'pwsh') {
        return send(res, 400, { ok: false, reason: 'enable must be "bash" or "pwsh"' })
      }
      const pwshPath = body.pwshPath === null
        ? null
        : typeof body.pwshPath === 'string' ? body.pwshPath.trim() : undefined
      if (typeof pwshPath === 'string' && pwshPath !== '' && !(await fileExists(pwshPath))) {
        return send(res, 200, { ok: false, reason: `not found: ${pwshPath}` })
      }

      const patch = profilePatchPath(ctx)
      let before: string
      try {
        before = await readFile(patch, 'utf8')
      } catch {
        return send(res, 500, { ok: false, reason: `cannot read ${patch}` })
      }

      let after: string
      try {
        after = rewritePatch(before, enable, pwshPath)
        // Re-parse before writing: a malformed patch voids the whole overlay and
        // the Host reports only "bad indentation".
        parseRows(after)
      } catch (error) {
        return send(res, 500, { ok: false, reason: error instanceof Error ? error.message : String(error) })
      }

      try {
        await writeFile(`${patch}.bak-${String(Date.now())}`, before, { encoding: 'utf8' })
        await atomicWrite(patch, after)
      } catch (error) {
        await atomicWrite(patch, before).catch(() => undefined)
        return send(res, 500, { ok: false, reason: `write failed: ${error instanceof Error ? error.message : String(error)}` })
      }

      // The Host watches this file, so the reload is asynchronous: report the
      // write, and let the page re-read rather than guessing the outcome.
      send(res, 200, { ok: true, reload: 'hot', patch })
    },
  }), 'dsh-shell-settings: apply route')
}

export default { name, inject, apply }
