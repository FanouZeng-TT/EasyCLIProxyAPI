## Global Model Mapping v2: 1-to-1 Rules, Expose-Only Mode, and Per-Rule Thinking Depth

- **New "Expose only mapped models" toggle (off by default)**: When enabled, `/v1/models`, `/v1beta/models`, and synced Agent model catalogs expose only the enabled logical models below (such as `opus`, `sonnet`, `haiku`, `fable`) across every connected client. Existing sessions calling real backend model IDs directly continue to work without interruption.
- **Streamlined 1-to-1 mapping table**: Each row maps one unique logical model name to one target backend model and one thinking depth policy. The target picker reads from a dedicated management endpoint for underlying backend models so all OAuth, API Key, and plugin models remain selectable even when expose-only mode is enabled.
- **Per-rule thinking depth control**: Choose **Inherit client** or lock a fixed thinking depth (`none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`) per logical model. The UI shows each target model's supported thinking capabilities, and the core automatically converts/clamps values across both native providers and plugin executors.

## Core Upgrade

- Upgraded the bundled core to `CLIProxyAPI 8.0.81`, adding `routing.expose-only-mapped-models`, per-mapping `thinking` overrides with unified conversion, and `GET /v8/management/routing/available-models`.

## Validation

- Passed 5,013 `CLIProxyAPI` unit tests across 24 packages, `-race` checks, `go vet`, and `gofmt`.
- Passed `EasyCLIProxyAPI` mapping tests, CSS/button/i18n architecture checks, release notes tests, TypeScript check, and production Vite build.
