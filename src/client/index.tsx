/**
 * Shell settings — Client half.
 *
 * A settings page that answers three questions the product otherwise leaves to
 * log reading: which shell executor is running, which executable it resolved,
 * and how to change either. Switching is a single click, and the page says
 * plainly what the sandbox allows before the user discovers it the hard way.
 *
 * @module @godgavin/dsh-shell-settings/client
 */

import { useEffect, useMemo, useState } from 'react'

export const name = 'dsh-shell-settings-client'

/** Only slots and locale are needed: the Host half owns the HTTP routes. */
export const inject = ['slots', 'locale']

const NS = 'settings.shellSettings'
const STATE_URL = '/plugins/dsh-shell-settings/state'
const APPLY_URL = '/plugins/dsh-shell-settings/apply'
const VALIDATE_URL = '/plugins/dsh-shell-settings/validate'

const zh = {
  nav: '本地 Shell',
  title: '本地 Shell',
  intro: 'DSH 通过一个本地 Shell 执行器运行命令。这里显示它当前用的是哪个、解析到哪个可执行文件，并可以在两个执行器之间切换。',
  loading: '正在读取…',
  retry: '重试',
  readFailed: '读取失败',
  current: '当前执行器',
  family: '类型',
  executable: '可执行文件',
  unresolved: '未能解析到可执行文件',
  source: '解析来源',
  sourceConfig: '配置文件指定',
  sourcePath: 'PATH 查找',
  sourceDetected: '已知安装目录',
  sourceLiteral: '退回字面量命令名（通常意味着失败）',
  mode: '权限模式',
  modeOk: '可正常执行',
  modeWarn: '该模式可能无法启动子进程',
  sandboxNotice: '仅保证在 danger-full-access 下可用。workspace-write 会用受限令牌启动子进程，Git Bash 与 Windows PowerShell 5.1 都可能启动失败（Win32 5 / Win32 1260）。',
  switchTitle: '切换执行器',
  switchHint: '两者互斥：ctx.shell 是单例服务，同时启用会导致注册冲突。切换会改写 profile 配置并触发热重载。',
  enableBash: '使用 Git Bash',
  enableBashWhy: 'Windows 上默认推荐：bash 已在 PATH 中，无需额外安装。',
  enablePwsh: '使用 PowerShell',
  enablePwshWhy: '需要机器上存在 pwsh 7 或 Windows PowerShell。',
  active: '使用中',
  switch: '切换到此',
  confirmSwitch: '确认切换？这会立即触发热重载，正在运行的任务可能受影响。',
  confirm: '确认',
  cancel: '取消',
  applying: '正在写入…',
  applied: '已写入配置，Host 正在热重载。若状态未更新，请刷新页面。',
  applyFailed: '写入失败',
  pathTitle: '可执行文件覆盖',
  pathHint: '仅对 PowerShell 生效。留空表示由自动探测决定。',
  pathPlaceholder: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.01\\powershell.exe',
  validate: '校验',
  pathOk: '文件存在',
  pathMissing: '文件不存在',
  savePath: '保存路径',
  clearPath: '清除覆盖',
  candidatesTitle: '探测到的候选',
  candidatesHint: 'DSH 自带的探测只查 WindowsPowerShell\\v1.0；这里额外扫描了同级目录。',
  candidateOk: '可用',
  candidateMissing: '不存在',
  useThis: '用作覆盖',
  noCandidates: '没有发现任何候选。',
  patchPath: '配置文件',
  bothEnabled: '两个执行器都被启用了，这会导致注册冲突。请只保留一个。',
  noneEnabled: '两个执行器都被禁用了，执行命令会失败。',
  probeError: '配置探测出错',
  famBash: 'Git Bash',
  famPwsh: 'PowerShell',
  famUnknown: '未知',
  noneTitle: '当前没有可用的 Shell 执行器',
  noneBody: '配置已写入，但热重载没有把新执行器注册成功（ctx.shell 是单例，重建顺序敏感）。请完全退出 DSH 后重新启动，重启后一定会恢复。',
  refresh: '刷新',
  refreshed: '已重新读取',
  restartTitle: '需要重启 DSH 才生效',
  restartBody: 'ctx.shell 是单例服务，热重载时新旧执行器会争抢同一个注册位。配置已写入，但只有重启 DSH 才能稳定切换。',
  bashNoPath: 'bash 的路径由 PATH 决定，无法在此配置：dsh-bash-local 的启动参数固定为命令名 bash，不接受路径覆盖。',
  candidatesPwsh: '可切换的 Shell 执行器',
  candidatesBash: '仅检测到（仅供参考）',
  switchableHint: '只有这两个家族能接管 ctx.shell；Agent 执行命令走的是其中之一。',
  referenceHint: '这些不会被 Agent 用于执行命令，只用于确认机器上装了什么。',
  kindPwsh7: 'PowerShell 7',
  kindPowershell: 'Windows PowerShell',
  kindBash: 'Git Bash',
  kindSh: 'Git sh',
  kindCmd: 'CMD',
  kindWsl: 'WSL 启动器',
  noSwitch: '不可切换',
  appliedRestart: '已写入配置。请完全退出 DSH 后重新启动以完成切换。',
}

const en = {
  nav: 'Local shell',
  title: 'Local shell',
  intro: 'DSH runs commands through one local shell executor. This page shows which one is active, which executable it resolved, and lets you switch.',
  loading: 'Loading…',
  retry: 'Retry',
  readFailed: 'Could not read the current state',
  current: 'Executor',
  family: 'Family',
  executable: 'Executable',
  unresolved: 'No executable resolved',
  source: 'Resolved from',
  sourceConfig: 'Configured path',
  sourcePath: 'PATH lookup',
  sourceDetected: 'Known install directory',
  sourceLiteral: 'Literal command name (usually a failure)',
  mode: 'Permission mode',
  modeOk: 'expected to work',
  modeWarn: 'may fail to start children',
  sandboxNotice: 'Only guaranteed under danger-full-access. workspace-write starts children with a restricted token, and both Git Bash and Windows PowerShell 5.1 may fail (Win32 5 / Win32 1260).',
  switchTitle: 'Executor',
  switchHint: 'They are exclusive: ctx.shell is a singleton, and enabling both breaks registration. Switching rewrites the profile config and triggers a hot reload.',
  enableBash: 'Use Git Bash',
  enableBashWhy: 'Recommended on Windows: bash is already on PATH, nothing to install.',
  enablePwsh: 'Use PowerShell',
  enablePwshWhy: 'Requires pwsh 7 or Windows PowerShell on this machine.',
  active: 'active',
  switch: 'Switch to this',
  confirmSwitch: 'Switch now? This triggers a hot reload and may interrupt a running turn.',
  confirm: 'Switch',
  cancel: 'Cancel',
  applying: 'Writing…',
  applied: 'Written. The Host is reloading; refresh if the state does not update.',
  applyFailed: 'Write failed',
  pathTitle: 'Executable override',
  pathHint: 'PowerShell only. Leave empty to let detection decide.',
  pathPlaceholder: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
  validate: 'Check',
  pathOk: 'File exists',
  pathMissing: 'File not found',
  savePath: 'Save path',
  clearPath: 'Clear override',
  candidatesTitle: 'Detected candidates',
  candidatesHint: 'DSH probes only WindowsPowerShell\\v1.0; this page scans sibling directories too.',
  candidateOk: 'usable',
  candidateMissing: 'missing',
  useThis: 'Use as override',
  noCandidates: 'No candidate found.',
  patchPath: 'Config file',
  bothEnabled: 'Both executors are enabled, which breaks registration. Keep exactly one.',
  noneEnabled: 'Both executors are disabled, so commands will fail.',
  probeError: 'Could not inspect the configuration',
  famBash: 'Git Bash',
  famPwsh: 'PowerShell',
  famUnknown: 'Unknown',
  noneTitle: 'No usable shell executor',
  noneBody: 'The config is written, but the hot reload did not manage to register the new executor (ctx.shell is a singleton and the rebuild order is sensitive). Fully quit DSH and start it again — a restart always recovers.',
  refresh: 'Refresh',
  refreshed: 'Re-read',
  restartTitle: 'Restart DSH to apply',
  restartBody: 'ctx.shell is a singleton: during a hot reload the old and new executors compete for the same registration slot. The config is written, but only a restart applies the switch reliably.',
  bashNoPath: 'The bash path comes from PATH and cannot be set here: dsh-bash-local launches the literal command name bash and accepts no path override.',
  candidatesPwsh: 'Switchable shell executor',
  candidatesBash: 'Detected only (for reference)',
  switchableHint: 'Only these families can own ctx.shell; agent commands run through one of them.',
  referenceHint: 'These never run agent commands. They are listed so you can see what the machine has.',
  kindPwsh7: 'PowerShell 7',
  kindPowershell: 'Windows PowerShell',
  kindBash: 'Git Bash',
  kindSh: 'Git sh',
  kindCmd: 'CMD',
  kindWsl: 'WSL launcher',
  noSwitch: 'not switchable',
  appliedRestart: 'Written. Fully quit DSH and start it again to finish switching.',
}

interface Candidate {
  kind: string
  path: string
  source: string
  exists: boolean
  runnable: boolean | 'unprobed'
  switchable: boolean
  warning?: string
}

interface State {
  executor: string
  family: 'bash' | 'pwsh' | 'unknown'
  resolvedPath: string | null
  resolvedFrom: string
  permissionMode: string
  expectedUsable: boolean
  candidates: Candidate[]
  rows: Record<string, { present: boolean; disabled: boolean; pwshPath?: string }>
  profilePatch: string
  configurablePaths: string[]
  probeError?: string
}

const card: React.CSSProperties = {
  border: '1px solid var(--dsw-alias-border-primary, #d9d9d9)',
  borderRadius: 10,
  padding: '14px 16px',
  marginBottom: 14,
  background: 'var(--dsw-alias-bg-module-platform, transparent)',
}

const label: React.CSSProperties = { fontSize: 12, opacity: 0.62, marginBottom: 4 }
const mono: React.CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12, wordBreak: 'break-all' }

/** Human name for one candidate family. */
function kindLabel(kind: string, t: (key: string) => string): string {
  switch (kind) {
    case 'pwsh7': return t('kindPwsh7')
    case 'powershell': return t('kindPowershell')
    case 'bash': return t('kindBash')
    case 'sh': return t('kindSh')
    case 'cmd': return t('kindCmd')
    case 'wsl-bash': return t('kindWsl')
    default: return kind
  }
}

function badge(text: string, tone: 'ok' | 'warn' | 'muted'): React.ReactElement {
  const color = tone === 'ok' ? '#1a7f37' : tone === 'warn' ? '#b26a00' : '#6b7280'
  const background = tone === 'ok' ? 'rgba(26,127,55,.12)' : tone === 'warn' ? 'rgba(178,106,0,.14)' : 'rgba(107,114,128,.12)'
  return (
    <span style={{ color, background, borderRadius: 6, padding: '1px 8px', fontSize: 12, whiteSpace: 'nowrap' }}>{text}</span>
  )
}

function ExecutorOption(props: {
  active: boolean
  title: string
  why: string
  activeLabel: string
  switchLabel: string
  disabled: boolean
  onChoose: () => void
}): React.ReactElement {
  return (
    <div
      style={{
        flex: '1 1 240px',
        border: `1px solid ${props.active ? 'var(--dsw-alias-border-selected, #4c8dff)' : 'var(--dsw-alias-border-primary, #d9d9d9)'}`,
        borderRadius: 10,
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        background: props.active ? 'rgba(76,141,255,.06)' : 'transparent',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <strong style={{ fontSize: 14 }}>{props.title}</strong>
        {props.active ? badge(props.activeLabel, 'ok') : null}
      </div>
      <div style={{ fontSize: 12, opacity: 0.72, lineHeight: 1.5 }}>{props.why}</div>
      {props.active ? null : (
        <button
          type="button"
          disabled={props.disabled}
          onClick={props.onChoose}
          style={{
            marginTop: 'auto',
            alignSelf: 'flex-start',
            border: '1px solid var(--dsw-alias-border-selected, #4c8dff)',
            background: 'transparent',
            color: 'inherit',
            borderRadius: 8,
            padding: '5px 12px',
            fontSize: 12,
            cursor: props.disabled ? 'default' : 'pointer',
            opacity: props.disabled ? 0.5 : 1,
          }}
        >
          {props.switchLabel}
        </button>
      )}
    </div>
  )
}

export function ShellSettingsSection(props: { t: (key: string) => string }): React.ReactElement {
  const t = props.t
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null)
  const [pending, setPending] = useState<'bash' | 'pwsh' | null>(null)
  const [pathDraft, setPathDraft] = useState('')
  const [pathCheck, setPathCheck] = useState<{ ok: boolean; text: string } | null>(null)

  const load = async (): Promise<void> => {
    setError(null)
    try {
      const response = await fetch(STATE_URL, { credentials: 'same-origin' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const value = (await response.json()) as State
      setState(value)
      setPathDraft(value.rows.pwsh?.pwshPath ?? '')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const apply = async (body: { enable: 'bash' | 'pwsh'; pwshPath?: string | null }): Promise<void> => {
    setBusy(true)
    setNotice(null)
    try {
      const response = await fetch(APPLY_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const value = (await response.json()) as { ok: boolean; reason?: string }
      if (!response.ok || !value.ok) {
        setNotice({ tone: 'warn', text: `${t('applyFailed')}: ${value.reason ?? `HTTP ${response.status}`}` })
        return
      }
      setNotice({ tone: 'ok', text: t('appliedRestart') })
      // Re-read anyway: the file is authoritative even when the reload lags.
      await new Promise(resolve => setTimeout(resolve, 800))
      await load()
    } catch (cause) {
      setNotice({ tone: 'warn', text: `${t('applyFailed')}: ${cause instanceof Error ? cause.message : String(cause)}` })
    } finally {
      setBusy(false)
      setPending(null)
    }
  }

  const checkPath = async (): Promise<void> => {
    try {
      const response = await fetch(VALIDATE_URL, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: pathDraft }),
      })
      const value = (await response.json()) as { ok: boolean; reason?: string }
      setPathCheck({ ok: value.ok, text: value.ok ? t('pathOk') : `${t('pathMissing')}${value.reason ? ` — ${value.reason}` : ''}` })
    } catch {
      setPathCheck({ ok: false, text: t('pathMissing') })
    }
  }

  const health = useMemo(() => {
    if (state === null) return null
    const bash = state.rows.bash
    const pwsh = state.rows.pwsh
    if (bash?.disabled === false && pwsh?.disabled === false) return { tone: 'warn' as const, text: t('bothEnabled') }
    if (bash?.disabled === true && pwsh?.disabled === true) return { tone: 'warn' as const, text: t('noneEnabled') }
    return null
  }, [state, t])

  if (error !== null) {
    return (
      <section style={card}>
        <strong>{t('title')}</strong>
        <p style={{ fontSize: 13, margin: '8px 0' }}>{t('readFailed')}: {error}</p>
        <button type="button" onClick={() => void load()}>{t('retry')}</button>
      </section>
    )
  }

  if (state === null) {
    return (
      <section style={card}>
        <strong>{t('title')}</strong>
        <p style={{ fontSize: 13, opacity: 0.7 }}>{t('loading')}</p>
      </section>
    )
  }

  const familyLabel = state.family === 'bash' ? t('famBash') : state.family === 'pwsh' ? t('famPwsh') : t('famUnknown')
  const sourceLabel =
    state.resolvedFrom === 'config' ? t('sourceConfig')
      : state.resolvedFrom === 'path-lookup' ? t('sourcePath')
        : state.resolvedFrom === 'detected' ? t('sourceDetected')
          : t('sourceLiteral')

  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 6px' }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>{t('title')}</h3>
        <button
          type="button"
          onClick={() => { void load(); setNotice({ tone: 'ok', text: t('refreshed') }) }}
          style={{
            border: '1px solid var(--dsw-alias-border-primary, #d9d9d9)',
            background: 'transparent',
            color: 'inherit',
            borderRadius: 8,
            padding: '3px 10px',
            fontSize: 12,
            cursor: 'pointer',
          }}
        >
          {t('refresh')}
        </button>
      </div>
      <p style={{ margin: '0 0 14px', fontSize: 13, opacity: 0.75, lineHeight: 1.6 }}>{t('intro')}</p>

      {state.family === 'unknown' ? (
        <div style={{ ...card, borderColor: '#b26a00', background: 'rgba(178,106,0,.08)' }}>
          <strong style={{ fontSize: 14 }}>{t('noneTitle')}</strong>
          <p style={{ fontSize: 12, margin: '6px 0 0', lineHeight: 1.7 }}>{t('noneBody')}</p>
        </div>
      ) : null}

      {state.probeError !== undefined ? (
        <div style={{ ...card, borderColor: '#b26a00' }}>
          <strong>{t('probeError')}</strong>
          <p style={{ ...mono, margin: '6px 0 0' }}>{state.probeError}</p>
        </div>
      ) : null}

      {health !== null ? (
        <div style={{ ...card, borderColor: health.tone === 'warn' ? '#b26a00' : undefined }}>{health.text}</div>
      ) : null}

      {/* Current state */}
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 15 }}>{familyLabel}</strong>
          {badge(state.executor, 'muted')}
          {badge(
            state.expectedUsable ? `${state.permissionMode} · ${t('modeOk')}` : `${state.permissionMode} · ${t('modeWarn')}`,
            state.expectedUsable ? 'ok' : 'warn',
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: '6px 12px', marginTop: 12, alignItems: 'baseline' }}>
          <span style={label}>{t('current')}</span>
          <span style={mono}>{state.executor}</span>
          <span style={label}>{t('executable')}</span>
          <span style={mono}>{state.resolvedPath ?? t('unresolved')}</span>
          <span style={label}>{t('source')}</span>
          <span style={{ fontSize: 12 }}>{sourceLabel}</span>
          <span style={label}>{t('patchPath')}</span>
          <span style={mono}>{state.profilePatch}</span>
        </div>
      </div>

      {/* Sandbox notice */}
      <div style={{ ...card, borderColor: state.expectedUsable ? undefined : '#b26a00', fontSize: 12, lineHeight: 1.7 }}>
        {t('sandboxNotice')}
      </div>

      {/* Executor switch */}
      <div style={card}>
        <strong style={{ fontSize: 14 }}>{t('switchTitle')}</strong>
        <p style={{ fontSize: 12, opacity: 0.72, margin: '6px 0 12px', lineHeight: 1.6 }}>{t('switchHint')}</p>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <ExecutorOption
            active={state.family === 'bash'}
            title={t('enableBash')}
            why={t('enableBashWhy')}
            activeLabel={t('active')}
            switchLabel={t('switch')}
            disabled={busy}
            onChoose={() => setPending('bash')}
          />
          <ExecutorOption
            active={state.family === 'pwsh'}
            title={t('enablePwsh')}
            why={t('enablePwshWhy')}
            activeLabel={t('active')}
            switchLabel={t('switch')}
            disabled={busy}
            onChoose={() => setPending('pwsh')}
          />
        </div>
        {pending === null ? null : (
          <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12 }}>{t('confirmSwitch')}</span>
            <button type="button" disabled={busy} onClick={() => void apply({ enable: pending })}>
              {busy ? t('applying') : t('confirm')}
            </button>
            <button type="button" disabled={busy} onClick={() => setPending(null)}>{t('cancel')}</button>
          </div>
        )}
        {notice === null ? null : (
          <p style={{ fontSize: 12, marginTop: 10, color: notice.tone === 'ok' ? '#1a7f37' : '#b26a00' }}>{notice.text}</p>
        )}
      </div>

      {/* Executable override */}
      <div style={card}>
        <strong style={{ fontSize: 14 }}>{t('pathTitle')}</strong>
        {state.configurablePaths.includes('pwsh') ? (
          <>
        <p style={{ fontSize: 12, opacity: 0.72, margin: '6px 0 10px' }}>{t('pathHint')}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            value={pathDraft}
            onChange={event => { setPathDraft(event.target.value); setPathCheck(null) }}
            placeholder={t('pathPlaceholder')}
            style={{ ...mono, flex: '1 1 320px', padding: '6px 10px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-primary, #d9d9d9)', background: 'transparent', color: 'inherit' }}
          />
          <button type="button" onClick={() => void checkPath()}>{t('validate')}</button>
          <button type="button" disabled={busy} onClick={() => void apply({ enable: state.family === 'pwsh' ? 'pwsh' : 'bash', pwshPath: pathDraft })}>
            {t('savePath')}
          </button>
          <button type="button" disabled={busy} onClick={() => void apply({ enable: state.family === 'pwsh' ? 'pwsh' : 'bash', pwshPath: null })}>
            {t('clearPath')}
          </button>
        </div>
        {pathCheck === null ? null : (
          <p style={{ fontSize: 12, marginTop: 8, color: pathCheck.ok ? '#1a7f37' : '#b26a00' }}>{pathCheck.text}</p>
        )}
          </>
        ) : null}
        <p style={{ fontSize: 12, opacity: 0.7, margin: state.configurablePaths.includes('pwsh') ? '10px 0 0' : '6px 0 0', lineHeight: 1.6 }}>
          {t('bashNoPath')}
        </p>
      </div>

      {/* Candidates */}
      <div style={card}>
        <strong style={{ fontSize: 14 }}>{t('candidatesTitle')}</strong>
        <p style={{ fontSize: 12, opacity: 0.72, margin: '6px 0 10px' }}>{t('candidatesHint')}</p>
        {state.candidates.length === 0 ? (
          <p style={{ fontSize: 12, opacity: 0.7 }}>{t('noCandidates')}</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {([
              [true, t('candidatesPwsh'), t('switchableHint')],
              [false, t('candidatesBash'), t('referenceHint')],
            ] as const).map(([switchable, heading, hint]) => {
              const rows = state.candidates.filter(candidate => candidate.switchable === switchable)
              if (rows.length === 0) return null
              return (
                <div key={heading}>
                  <div style={{ ...label, marginBottom: 2 }}>{heading}</div>
                  <div style={{ fontSize: 11, opacity: 0.55, marginBottom: 8 }}>{hint}</div>
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {rows.map(candidate => (
                      <li key={candidate.path} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        {badge(candidate.exists ? t('candidateOk') : t('candidateMissing'), candidate.exists ? 'ok' : 'muted')}
                        {badge(kindLabel(candidate.kind, t), candidate.switchable ? 'ok' : 'muted')}
                        <span style={{ ...mono, flex: '1 1 220px' }}>{candidate.path}</span>
                        <span style={{ fontSize: 11, opacity: 0.6 }}>{candidate.source}</span>
                        {candidate.exists && candidate.switchable && candidate.kind !== 'bash' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => { setPathDraft(candidate.path); setPathCheck({ ok: true, text: t('pathOk') }) }}
                          >
                            {t('useThis')}
                          </button>
                        ) : null}
                        {candidate.warning === undefined ? null : (
                          <div style={{ flex: '1 1 100%', fontSize: 11, color: '#b26a00', lineHeight: 1.6 }}>
                            {candidate.warning}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

export function apply(ctx: any): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-shell-settings: dictionaries')
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'shell-settings',
    order: 18,
    label: () => t('nav'),
    inject: () => ({ t }),
  }, ShellSettingsSection))
}
