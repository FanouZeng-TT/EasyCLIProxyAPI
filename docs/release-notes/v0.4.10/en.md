## Global Model Mapping (Works Across All Agents)

- Added a dedicated **Model Mapping** page in the sidebar to map custom logical model names (such as `opus`, `sonnet`, `haiku`, `fable`, or any custom slot) to any real upstream model (OAuth, API Key, or plugin models).
- Added a grouped many-to-one mapping table: a single rule row can hold multiple logical model name tags (separated by Enter, comma, space, or paste) pointing to the same target model, making bulk model switching clean and fast.
- Changes take effect immediately via hot reload across every Agent connected to the proxy (Claude Code, Codex, OpenCode, Cursor, Claude Desktop, and any SDK/CLI client) without restarting clients.
- Built-in validation guards against empty targets, spaces, self-mappings, duplicate names, and circular mappings, with one-click copy on each logical name tag.

## Core Upgrade

- Upgraded the bundled core to `CLIProxyAPI 8.0.78` with native v8 `routing.model-mappings` config, management API, and hot-reload support.
- Enabled logical model names are automatically exposed via `/v1/models` and `/v1beta/models` inheriting target model metadata (such as context window), and requests are rewritten uniformly before plugin routing and upstream execution while preserving thinking suffixes.

## Validation

- Passed `CLIProxyAPI` unit tests across config, registry, execution handlers, and API packages.
- Passed `EasyCLIProxyAPI` unit tests for mapping helpers, release notes, release version workflow, and frontend TypeScript/Vite build.
- Verified hot reload, grouped mappings, and live proxy requests end to end locally.
