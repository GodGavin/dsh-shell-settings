# dsh-shell-settings

See and change the local shell executor from the DSH settings page.

DSH runs agent commands through **one** shell executor that owns the `ctx.shell`
singleton, and nothing in the product tells you which one that is, which
executable it resolved to, or how to change either. This plugin adds a settings
page that answers all three.

![Settings page](docs/screenshot.png)

## What it shows

- **Active executor** — the concrete provider class (`SandboxBashExecutor` or
  `SandboxPwshExecutor`), the executable it resolved, and how it was found
  (configured path / PATH / known install directory).
- **Permission mode** — and whether that mode can start a child process at all.
- **Every candidate on the machine**, split into two groups:
  - *Switchable* — PowerShell 7, Windows PowerShell, Git Bash. Only these two
    families can own `ctx.shell`.
  - *Detected only* — Git `sh`, `cmd`, the WSL launcher, `zsh`, `fish`. Listed so
    you can see what exists; none of them runs agent commands.

## What it fixes that DSH does not

DSH's own `candidatePwshPaths()` probes exactly one Windows PowerShell location:

```
%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe
```

A machine can keep the executable in a **differently named sibling** — this one
has `v1.01`, with `v1.0` holding only `Modules`. Detection then falls through to
the literal string `"pwsh"`, and the failure surfaces as a bare `ENOENT` with no
hint about what to configure.

This page scans every sibling directory, so `v1.01` shows up and can be selected.

It also flags the other trap: `%SystemRoot%\System32\bash.exe` is the **WSL
launcher**, not a shell. A bare `bash` on Windows can resolve to it, which is why
DSH disables `tool-bash` on win32.

## Usage

1. Open **Settings → Local Shell**.
2. Read the current state. If the permission mode is not `danger-full-access`, a
   banner explains why commands may fail.
3. To switch, pick the other executor card and confirm.
4. **Restart DSH.** See the limitation below.

For PowerShell, you can also set an explicit executable path, check that it
exists, and clear the override again.

## Limitation: switching needs a restart

`ctx.shell` is a **singleton service**. During a hot reload the Loader builds the
incoming row before disposing the outgoing one, so the new executor can collide
with the old registration:

```
Error: service "shell" has been registered at <Sandbox...Executor>
```

The plugin writes both rows in one atomic edit and orders the winning row first,
which makes a `bash → pwsh` switch succeed live. The reverse direction is not
reliable, and a failed reload leaves the session without a shell service at all.

So the page states it plainly: **the configuration is written, restart DSH to
finish switching.** A restart always applies the file correctly.

## Limitation: danger-full-access only

Under `workspace-write` DSH starts child processes with a **restricted token**,
and both families can fail to launch:

| Failure | Meaning |
| --- | --- |
| `couldn't create signal pipe, Win32 error 5` | Git Bash: the restricted token cannot create the pipe MSYS needs |
| `CreateProcessAsUserW failed (Win32 1260)` | Windows PowerShell: the token may not use that logon type |

This plugin reports the mode and warns; it does not fix the sandbox. Use
`danger-full-access` if you need the terminal.

## Limitation: bash has no configurable path

`dsh-bash-local` launches the literal command name `bash` and its `Config` schema
has no path field, so no override is possible. The page says so instead of
offering a control that would do nothing.

PowerShell does accept `pwshPath`, so that override is offered.

## Install

```powershell
dsh plugin --profile desktop add github:GodGavin/dsh-shell-settings
```

Then add `@godgavin/dsh-shell-settings` to `dsh.profile.bundles` in the profile's
`package.json`, and restart DSH.

## How it works

- **Host** (`lib/index.mjs`) registers three routes on `ctx.webServer`:
  `GET /plugins/dsh-shell-settings/state`, `POST .../apply`, `POST .../validate`.
- **Client** (`lib/client.js`) registers a `settings.section` slot.
- Writes edit the profile's `cordis.patch.yml` with a comment-preserving YAML
  document edit, re-validate before touching the file, keep a timestamped
  backup, and write through a temporary file.

It deliberately does **not** use `configEditor`: that service writes only the
`config` key and never touches `disabled`, which is the flag that chooses the
executor. See `docs/aegis/evidence/2026-12-04-shell-settings-v1-config-editor.md`.

## License

MIT
