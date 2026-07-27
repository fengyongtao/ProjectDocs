# AGENTS.md — ProjectDocs 代理导航入口

> 本文件是 AI 代理与新贡献者的**导航入口**，不是完整文档。先读本文定位任务，再按下方链接深入。

## 项目定位

ProjectDocs（“项目文档管理”）是一个 **Electron + TypeScript + React** 的本地桌面客户端：把本地文件、在线文档、图片和 Markdown 统一纳入按“需求 / 开发 / 测试 / 运维”四阶段组织的项目工作空间，并提供只读文档查询智能体（智能问答）。首版仅单机本地，不做云同步、协作或语义索引。

## 环境与常用命令

- 运行时：Node 20（见 `package.json` 的 devDependencies；CI 使用 Node 20）。
- 安装依赖：`npm install`
- 开发调试：`npm run dev`（electron-vite dev）
- 类型检查：`npm run typecheck`（`tsc --noEmit`，最快的反馈层）
- 静态检查：`npm run lint`（ESLint + typescript-eslint，含渲染层 React Hooks 规则；`npm run lint:fix` 自动修复）
- 全量测试：`npm test`（vitest run）
- 覆盖率测试（CI 同款闸门）：`npm run test:coverage`（vitest run --coverage，含覆盖率阈值校验，本地复现 CI 测试步骤）
- 聚焦测试（针对单文件或目录）：`npm run test:file -- tests/<name>.test.ts`（verbose 逐条输出，便于定位失败；也可传目录如 `tests/`）
- 监听测试（改动后增量快速反馈）：`npm run test:watch`（vitest 监听模式，基于模块图仅重跑受影响用例）
- 构建：`npm run build`（先 typecheck 再 electron-vite build）
- 打包：`npm run dist`（Windows x64 portable）

## 目录路由

| 路径 | 职责 | 代理何时进入 |
| --- | --- | --- |
| `src/main/index.ts` | Electron 主进程入口、应用生命周期、IPC 处理器聚合（约 1.5k 行） | 改动 IPC、窗口、启动逻辑时 |
| `src/main/services/` | 主进程核心服务（见下方“核心服务”） | 业务逻辑与数据读写 |
| `src/preload/index.ts` | contextBridge 暴露给渲染层的 IPC 契约 | 新增/修改渲染层可调用的能力 |
| `src/renderer/src/` | React UI：`main.tsx` 正常模式（约 5k 行）、`dock.tsx` 简易模式贴边坞、`AgentPanel.tsx` 智能问答、`projectDocsClient.ts` 渲染层 API 客户端 | 界面与交互 |
| `src/shared/` | 主/渲染共享类型与常量：`types.ts`、`stages.ts`（四个固定阶段）、`agentProviders.ts`、`layoutSettings.ts` | 跨进程数据结构 |
| `tests/` | vitest 单元测试（约 30 个 `*.test.ts`） | 任何改动后 |
| `docs/` | 需求、数据结构与规格/计划文档 | 理解意图与边界 |

### 核心服务（`src/main/services/`）

- `projectFileStore.ts`：项目索引与文件/目录纳入的核心（约 1k 行）。
- `projectPath.ts`：项目路径边界校验。**高风险**。
- `onlineDocumentReader.ts`：在线文档沙箱读取。**高风险**。
- `agentToolExecutor.ts` / `agentConversationService.ts` / `agentRetrieval.ts` / `agentModelClient.ts` / `agentPrompt.ts`：只读文档查询智能体的工具、会话、检索与模型调用。
- `agentSettingsStore.ts`：模型供应商与 API 密钥（**仅主进程加密持久化**）。
- `agentConversationStore.ts`：会话历史持久化（`agent-history/v1`，不写入项目目录）。
- `appSettingsStore.ts` / `hotkeySettings.ts` / `documentPreview.ts` / `projectSharePackage.ts`：设置、全局快捷键、预览、项目分享包。

## 高风险区域（改动前务必谨慎）

- **路径边界**：`projectPath.ts`、`projectFileStore.ts` 必须同时通过相对路径与真实路径校验，符号链接不得绕过项目目录。改动后跑 `projectFileStore.test.ts`、`onlinePreview.test.ts`。
- **API 密钥**：只保存在主进程并使用操作系统加密能力持久化，渲染层只能读取“是否已配置”。不要把密钥传到渲染层或写入项目目录。
- **在线文档沙箱**：读取必须禁用 Node 集成、启用上下文隔离与沙箱，只提取可见正文，不读取凭证、不弹窗、不下载、不跳转未登记页面。
- **智能问答工具边界**：每次工具调用都要在主进程校验文档 ID 属于当前会话；不提供写文件/执行命令/下载等工具；发送给模型的 URL 必须脱敏。见 `docs/requirements.md` 第 8 节。
- **IPC 契约**：`preload/index.ts` 与 `src/main/index.ts` 的处理器需成对修改，并更新 `src/shared/types.ts`。

## 改动后校验路由

1. 类型：`npm run typecheck`
2. 静态检查：`npm run lint`
3. 相关测试：`npm run test:file -- tests/<name>.test.ts`（或全量 `npm test`）；提交前建议跑 `npm run test:coverage` 复现 CI 的覆盖率阈值闸门（阈值见 `vitest.config.ts`）
4. 提交进入基线前，CI（`.github/workflows/ci.yml`）会再次运行 typecheck、lint、`npm run test:coverage`（测试 + 覆盖率阈值）与构建。

## 深入文档

- 需求说明：[docs/requirements.md](docs/requirements.md)
- 数据结构：[docs/data-structure.md](docs/data-structure.md)
- 设计规格：[docs/superpowers/specs/](docs/superpowers/specs/)（如简易模式贴边坞、待办提醒、项目智能体原型设计）
- 实施计划：[docs/superpowers/plans/](docs/superpowers/plans/)

## 边界与约定

- 首版只做单机本地：不引入云同步、协作、权限系统、OCR、语义搜索或在线快照。
- 不要手改生成产物目录：`out/`、`dist/`、`node_modules/`（见 `.gitignore`）。
- `.worktrees/` 是隔离的开发工作树，不属于当前基线工作区，勿在本仓库改动中混入。

## 打包发布规则

- 每次执行正式打包前必须先递增 `package.json` 和 `package-lock.json` 的版本号，不得覆盖或复用上一次发布版本号。
- 未指定版本策略时默认递增补丁版本，例如 `0.2.0` 升级为 `0.2.1`。
- 打包完成后必须核对产物文件名、文件版本、生成时间、大小和 SHA-256，并明确说明是否完成数字签名。
