# dsh-plugin-switch

## DeepSeek Harness Desktop 0.3.x

Targets the Desktop 0.3 API (from 0.3.0-rc.1, before any 0.4 prerelease). Verified against 0.3.0-rc.2; the original adapter was verified on rc.1. Future 0.3 releases must retain these APIs. No compatibility exemption is required.

Open **Plugins → Plugin switches**, find an installed extension and choose **Manage**. Its native detail page contains the switches and enforces access and restart policy. This version has no independent sidebar or chat command; it does not expose a management HTTP route, change MCP runtime state directly, or replay the old sidecar. Earlier DSH releases use the repository’s older builds.

### Earlier releases

DeepSeek Harness plugin: a sidebar panel that lists every loader entry — plugins and MCP servers — and stops or starts each one at runtime. No config edits, no Host restart.

## What you get

A **插件开关** tab in the sidebar (registered through `dsh-better-sidebar`):

- search by package name or loader id;
- running / total counter;
- one row per entry: status dot, package name, loader id, and a 停用 / 启用 button;
- the choice is remembered in `~/.dsh/plugin-switch-state.json` and re-applied on the next boot.

A `plugin_switch` tool is also registered for scripted sessions and the CLI:

```
plugin_switch action=list
plugin_switch action=disable id=rea-mcp
plugin_switch action=enable  id=rea-mcp
```

## Semantics

- Stop = `entry.update({ disabled: true })` on the loader entry: the running fiber is disposed, an MCP client disconnects and its tools leave the registry.
- Start = the reverse; the fiber re-applies and tools come back.
- **Patch files are never rewritten** — comments and hand formatting in `cordis.patch.yml` stay intact.
- Switches are recorded in a sidecar file and replayed at startup. Delete `~/.dsh/plugin-switch-state.json` to fall back to whatever the profile declares.
- `id` resolves by exact loader id, exact package name, then a unique substring; ambiguous keys are rejected with the candidate list instead of guessing.
- The plugin refuses to switch itself off.

## Install

```bash
dsh plugin --profile <profile> add link:/path/to/dsh-plugin-switch
```

or from GitHub:

```bash
dsh plugin --profile <profile> add github:Attiv/dsh-plugin-switch
```

The panel needs `dsh-better-sidebar` (optional peer). Without it the host half still works; there is just no sidebar page.

## Development

```bash
node --test test.mjs
```

Tests cover listing, toggling, restore-on-boot, id resolution, ambiguous keys, cross-site rejection and self-protection.
