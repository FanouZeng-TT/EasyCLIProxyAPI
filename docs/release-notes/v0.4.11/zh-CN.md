## 全局模型映射升级：一对一规则、仅暴露映射模型与思考深度控制

- **新增总开关「仅暴露全局映射模型」（默认关闭）**：开启后，代理对外（`/v1/models`、`/v1beta/models` 及各 Agent 同步的模型目录）只暴露下方已启用的逻辑模型（如 `opus`、`sonnet`、`haiku`、`fable`），让所有接入的客户端共享统一精简的模型列表；老会话直接请求真实后台模型名依然放行不中断。
- **一对一极简规则表**：每行定义 1 个唯一逻辑模型名、1 个目标后台模型与 1 个思考深度策略；目标模型选择器改走独立的真实后台模型清单接口，即使开启「仅暴露全局映射模型」也能完整选取全部 OAuth、API Key 与插件模型。
- **支持规则级思考深度策略**：每条映射规则支持选择「继承客户端」或固定思考深度档位（`none` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max`），下方自动展示目标模型支持的档位或预算范围，并复用内核折算策略自动对齐目标模型能力（覆盖原生渠道与插件执行器）。

## 内核升级

- 捆绑内核升级至 `CLIProxyAPI 8.0.81`，新增 `routing.expose-only-mapped-models` 配置、`routing.model-mappings[].thinking` 规则级思考深度覆盖与统一折算，以及管理接口 `GET /v8/management/routing/available-models`。

## 验证范围

- `CLIProxyAPI` 24 个相关包共 5,013 条单元测试、竞态检测（`-race`）、`go vet` 与 `gofmt` 全部通过。
- `EasyCLIProxyAPI` 映射校验单测、样式/按钮/本地化回归校验、TypeScript 类型检查与 Vite 生产构建全部通过。
