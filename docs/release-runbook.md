# EasyCLIProxyAPI 发版手册与历史踩坑记录

本仓库面向 **macOS（aarch64 + amd64）与 Linux（aarch64 + amd64）共 4 个平台**的便携包 + 客户端内建自动更新（Ed25519 签名清单）；**不再构建和发布 Windows 版本**。以下记录历次发版（`v0.4.7`–`v0.4.12`）实测验证过的关键坑点与标准发版 SOP。

## 发布平台范围（精简定版）

- **保留**：`Darwin-aarch64`、`Darwin-amd64`、`Linux-aarch64`、`Linux-amd64`（4 个安装包）+ `portable-update-darwin-v2.json`、`portable-update-darwin.json`、`portable-update-linux.json`（3 份更新清单）。
- **不再发布**：Windows（`windows-amd64` / `windows-aarch64`）已从 `.github/workflows/release.yml` 矩阵与清单循环中移除，减少 CI 分钟数消耗与账号风控风险。

## 历史踩坑清单

1. **GitHub Actions Apple Silicon Runner 频繁排队超时 / 被取消**
   - 现象：`v0.4.11` 连续尝试 `macos-15`、`macos-14`、`macos-26` 均在 `Build darwin-aarch64` 卡队列超时被取消，导致 `Publish GitHub release` 整段跳过（但其余 3 个目标平台 `darwin-amd64` / `linux-amd64` / `linux-aarch64` 通常都能编完并留存 14 天 Artifact）。
   - 规避：推 tag 触发 CI 的同时，可在本机 Apple Silicon 2 分钟直接编译 `EasyCLIProxyAPI-v<ver>-Darwin-aarch64.tar.gz`。若云端 `darwin-aarch64` 卡死，直接下载云端其余 3 个平台包 + 本机 `Darwin-aarch64` 创建 Release，再跑 25 秒的 `Sign Release Manifests` 云端补签即可，无需死等 macOS 队列。

2. **自动更新签名私钥只在 GitHub Secrets，本机手动上传包必须补签清单**
   - 现象：本机未购 Apple 开发者证书，macOS 客户端自动更新依赖 `portable-update-darwin-v2.json` 内的 **Ed25519 签名**（私钥 `MACOS_UPDATE_ED25519_PRIVATE_KEY` 仅存在 GitHub Secrets，无法导出）。若仅手动上传 `.tar.gz` 而不补签清单，手动下载可用但软件内「检查更新 / 一键升级」检测不到或验签失败。
   - 规避：统一通过 `.github/workflows/sign-release-manifests.yml`（运行在 `ubuntu-24.04`，秒启动、不编译代码，~15 秒完成）传入 `release_tag=vX.Y.Z` 生成并上传带签名的 `portable-update-*.json`。
   - **硬性铁律：老客户端强校验双架构齐全！** `src-tauri/src/app_update.rs` 的 `validate_portable_update_asset_catalog` 硬编码检查 `assets.len() == 2`（缺 `darwin-amd64` 会直接报错 `The application update manifest must include both Darwin architectures`）。因此 **macOS 必须同时提供 `Darwin-aarch64` 和 `Darwin-amd64` 两个包**！
   - **永久摆脱 GitHub macOS 排队的本机双架构编译法**：GitHub 免费账号的 `macos-15-intel` 与 `macos-26` 均常在排队 15 分钟后被取消；但本机 Apple Silicon Mac 自带通用 macOS SDK（`clang -arch x86_64` 原生可用），只需临时下载官方 `rust-1.97.1-aarch64-apple-darwin` + `rust-std-1.97.1-x86_64-apple-darwin` 到 `/tmp/rust-official`（Homebrew 版 `rustc` 带 `(Homebrew)` 标记无法混用官方 `rust-std`），即可在本机 3 分钟内直接编完 **M 芯片 + Intel 双架构 Mac 包**，云端只需负责 5 分钟的 Linux 双架构和 10 秒的补签！

3. **更新说明文件必须随 Tag 提交且目录名严格匹配（以后只写中文）**
   - 现象：`scripts/release-notes.mjs` 与 `sign-release-manifests.yml` 会按 tag 读取 `docs/release-notes/vX.Y.Z/zh-CN.md`，不读取网页手改的 Release 正文。漏建文件会导致客户端内显示缺失提示。
   - 规避：**以后发版只需编写一份清晰简洁的 `docs/release-notes/vX.Y.Z/zh-CN.md`**（不需要再写英文/繁中/日文），`scripts/release-notes.mjs` 会在只有中文时直接输出干净的纯中文 Release 正文；提交前跑 `bun test tests/releaseNotes.test.ts` 验证即可。

4. **捆绑内核 Release 的 `checksums.txt` 必须包含全部目标平台**
   - 现象：`v0.4.11` 打包时曾遇到 `CLIProxyAPI v8.0.81` 的 `checksums.txt` 漏掉 `darwin_aarch64` 校验行（仅 9 行），导致 `scripts/portable.mjs` 校验中断、险些产出缺少内置内核的残包。
   - 规避：若升级了 `core-version.txt`，发 GUI 前先核验对应 `CLIProxyAPI` Release 的 `checksums.txt` 包含全部 10 个平台压缩包校验行；打包完成后务必校验 `.app/Contents/Resources/cpa-core/` 或 `portable-app.json` 与 `core-version.txt` 均非空。

5. **本机打包 macOS `.app` 便携包的 3 个强制步骤**
   - 先用 `node scripts/portable.mjs --binary src-tauri/target/release/cpa-gui --output release/<stem> --os darwin --arch aarch64 --download true` 生成 `portable-app.json` 并下载校验内置内核。
   - 拷贝 `release/<stem>/portable-app.json` 到仓库根目录后再执行 `APPLE_SIGNING_IDENTITY='-' bun tauri bundle --bundles app --ci --config src-tauri/tauri.dmg.conf.json`。
   - 必须执行 `codesign --force --deep --sign - "$app_path"` + `codesign --verify --deep --strict "$app_path"` 封包签名（防止 Gatekeeper 报应用损坏），并用 `COPYFILE_DISABLE=1 tar -czf` 打包（避免混入 macOS `._*` 扩展属性文件）。

6. **分支基线与版本号单一真相源**
   - 本仓库自 `0.4.10` 起发版提交演进在 `release/0.4.x` 分支（`origin/main` 停在 `0.4.9` + 轻量签名 workflow）；切新版本分支请基于最新 `origin/release/0.4.x`，切勿误基于旧 `main` 覆盖。
   - 版本号唯一真相源为 `src-tauri/Cargo.toml`，必须用 `node scripts/set-version.mjs <X.Y.Z>` 同步更新 `Cargo.toml` 与 `Cargo.lock`（自动校验 `cargo metadata`），严禁只改半边。

7. **GitHub Actions 账户级停用（`HTTP 422: Actions has been disabled for this repository`）**
   - 现象：`v0.4.12` 推送 tag 后完全无 CI 触发，手动调用 `workflow_dispatch`（无论是 `release.yml` 还是 `sign-release-manifests.yml`）均报 `HTTP 422: Actions has been disabled for this repository`，即使仓库级 `actions/permissions` API 仍返回 `enabled: true`（通常是短时间内多次 6 平台矩阵构建触发了 GitHub 账户级风控或额度锁）。
   - 规避：
     - 未恢复 Actions 前，先本机编好 `Darwin-aarch64` 并以 `gh release create vX.Y.Z --latest=false` 发布，**不要**把无签名清单的版本设为 `Latest`，否则老版本客户端点击「检查更新」请求 `/releases/latest/download/portable-update-darwin-v2.json` 会报 404。
     - 长期解法二选一：① 在 GitHub 网页 `Settings / Billing / Support` 解锁 Actions 后补跑 25 秒的 `Sign Release Manifests` 并勾选为 `Latest`；② 后续若希望彻底摆脱 GitHub Actions，可更换一对本机保管的 Ed25519 密钥（更新 `src-tauri/src/app_update.rs` 公钥，过一版手动升级后即可永久本机直接签发自动更新清单）。

---

## 标准发版流程（SOP）

```bash
# 1. 更新版本并校验
node scripts/set-version.mjs 0.4.12

# 2. 编写中文更新说明 docs/release-notes/v0.4.12/zh-CN.md 并验证
bun test tests/releaseNotes.test.ts
node scripts/release-notes.mjs --tag v0.4.12 --output /tmp/rn.json --body-output /tmp/rn.md

# 3. 跑通核心单测与构建
(cd src-tauri && cargo test --bin cpa-gui usage:: -- --skip agent_usage)
bun run check && bun run build

# 4. 提交、推送发版分支与 Tag（触发全平台 CI）
git checkout -b release/0.4.12
git push -u origin release/0.4.12
git tag v0.4.12 && git push origin v0.4.12

# 5. 若 GitHub Actions 4 平台（macOS×2 + Linux×2）自动完成 -> 直接跳到第 6 步回验；
#    若 darwin-aarch64 卡队列，则本机编译 + 拼齐云端 3 包 + 触发云端 25 秒补签：
bun install --frozen-lockfile
bun tauri build --no-bundle
node scripts/portable.mjs --binary src-tauri/target/release/cpa-gui \
  --output release/EasyCLIProxyAPI-v0.4.12-Darwin-aarch64 --os darwin --arch aarch64 --download true
cp release/EasyCLIProxyAPI-v0.4.12-Darwin-aarch64/portable-app.json portable-app.json
APPLE_SIGNING_IDENTITY='-' bun tauri bundle --bundles app --ci --config src-tauri/tauri.dmg.conf.json
app="src-tauri/target/release/bundle/macos/EasyCLIProxyAPI.app"
test -s "$app/Contents/Resources/portable-app.json" && test -s "$app/Contents/Resources/core-version.txt"
codesign --force --deep --sign - "$app" && codesign --verify --deep --strict "$app"
COPYFILE_DISABLE=1 tar -czf EasyCLIProxyAPI-v0.4.12-Darwin-aarch64.tar.gz -C "$(dirname "$app")" "$(basename "$app")"
# 上传全部 4 平台包（macOS×2 + Linux×2）后触发签名工作流：
gh workflow run sign-release-manifests.yml --repo FanouZeng-TT/EasyCLIProxyAPI --ref main -f release_tag=v0.4.12

# 6. 线上回验客户端自动更新清单（版本号、SHA-256 与 Ed25519 签名）
curl -fsSL https://github.com/FanouZeng-TT/EasyCLIProxyAPI/releases/latest/download/portable-update-darwin-v2.json
```
