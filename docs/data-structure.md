# 项目文档管理工具数据结构说明

## 目录

- [1. 工作空间结构](#1-工作空间结构)
- [2. 项目索引](#2-项目索引)
- [3. 核心类型](#3-核心类型)
- [4. 存储类型](#4-存储类型)
- [5. 删除边界](#5-删除边界)
- [6. 智能问答契约](#6-智能问答契约)

## 1. 工作空间结构

工作空间目录下保存一个 `.project-docs/projects.json` 注册表，用于记录当前工作空间中的项目列表。

每个项目在工作空间下对应一个独立目录。项目目录下保存 `.project-docs/project.json`，并在同级创建四个固定阶段目录。

示例：

```text
workspace/
  .project-docs/
    projects.json
  示例项目/
    .project-docs/
      project.json
    需求阶段/
    开发阶段/
    测试阶段/
    运维阶段/
```

## 2. 项目索引

`project.json` 保存项目基础信息、目录树和文档条目。索引负责记录文档归属、标题、标签、备注、项目内路径、原始路径或在线 URL。

实际文档文件保存在项目目录中的对应阶段目录或子目录下。

## 3. 核心类型

`WorkspaceSettings` 保存全局工作空间路径、上一次打开项目 ID、界面布局设置和快捷键设置。

`WorkspaceSettings.layout.mode` 保存显示模式，默认值为 `simple`：

- `normal`：正常模式，显示完整项目文档管理界面。
- `simple`：简易模式，只显示当前项目的目录文件树，并在单击文件时使用系统默认程序打开。

`HotkeySettings` 保存是否启用快捷键，以及用于快速唤醒和最小化主窗口的 Electron accelerator 字符串。

`SimpleModeDockSnapshot` 保存简易模式工具坞展示所需的当前项目名称、项目简称和错误提示。该类型只用于主窗口、主进程和工具坞窗口之间同步展示状态，不写入项目索引或设置文件。

`SimpleModeDockAction` 表达工具坞向主窗口发出的操作命令，包括展开窗口、打开项目列表和打开设置。主进程负责先恢复主窗口，再把项目列表或设置命令转发给主页面。

`ProjectInfo` 保存项目 ID、名称、路径、创建时间和更新时间。

`TreeNode` 保存目录 ID、名称、父目录、所属阶段、项目内相对路径、目录来源类型、远程目录路径、是否固定阶段目录和排序值。

`DocumentItem` 保存文档 ID、标题、类型、存储类型、所属目录、项目内相对路径、原始路径、在线 URL、标签、备注、最近打开时间和收藏状态。

## 4. 存储类型

第一版使用五种固定存储类型：

- `ImportedLocalFile`：普通本地文件副本。
- `OnlineShortcut`：在线文档 `.url` 快捷方式。
- `MarkdownFile`：Markdown 文件副本。
- `ImageFile`：图片文件副本。
- `RemoteFile`：远程目录链接中的文件索引，只记录原始 UNC 或链接路径，不复制文件。

## 5. 删除边界

删除文档只删除项目工作空间中的副本或 `.url` 文件以及索引记录，不删除外部原始文件、远程目录文件或在线文档。

删除目录只作用于项目工作空间内的目录、远程目录快捷方式和索引记录。固定一级阶段目录不允许删除。

## 6. 智能问答契约

智能问答使用独立于 `WorkspaceSettings` 和项目索引的配置文件 `agent-settings.json`。该文件位于 Electron 用户数据目录，保存供应商、API 地址、模型名称和经过系统加密的 API 密钥，不进入项目分享包。会话历史另存到同一用户数据目录的 `agent-history/v1`，同样不进入项目分享包。

```text
Electron userData/
  agent-settings.json
  agent-history/
    v1/
      projects/
        <projectId>/
          conversations/
            <conversationId>.json
```

每个会话使用独立 JSON 文件，写入时先生成同目录临时文件，再通过 `rename` 原子替换。项目 ID 和会话 ID 必须通过安全字符校验，不能参与任意路径拼接。会话文件只保存问题、回答、来源、错误和工具步骤，不单独保存 API 密钥、Cookie、令牌或原始在线/本地正文；回答可能包含模型生成的引用或摘要。列表读取遇到单个损坏文件时保留原文件、记录包含路径与错误类型的警告，并继续返回其他有效会话；按 ID 读取该损坏会话时仍严格抛错。

核心契约如下：

- `AgentSettings`：向页面返回供应商、API 地址、模型名称和 `apiKeyConfigured` 状态，不返回密钥明文。
- `UpdateAgentSettingsInput`：接收供应商、API 地址、模型名称及可选的新密钥。
- `AgentContextSelection`：表达一个目录或文档上下文条目；空数组明确表示整个项目。
- `AgentConversationSummary`：保存会话 ID、项目 ID、标题、上下文快照、运行状态、消息数量、最后消息摘要及时间。
- `AgentConversation`：在摘要基础上保存持久化消息和最近错误；会话与上下文集合不是同一个标识，同一上下文允许多个会话。
- `AgentConversationMessage`：保存用户或助手消息、`pending/completed/failed/cancelled/interrupted` 状态、来源、截断信息、工具步骤和可追踪错误。
- `AgentRunStep`：保存 `search/read/answer` 类型、标题、结果摘要、状态和起止时间；只表达可观察动作，不保存模型内部推理。
- `AgentAnswer`：保存模型回答、本轮实际证据来源、上下文截断状态、遗漏文档数量和运行步骤。
- `AgentSource`：保存来源文档 ID、标题、项目内路径或 URL、来源类型、正文读取状态、是否包含正文及降级原因。
- `AgentSourceReadStatus`：包含 `included`、`metadata-only`、`login-required`、`unsupported`、`timeout` 和 `failed`。
- `OnlineDocumentAuthEvent`：表达认证窗口创建、导航、原文档验证、登录态持久化、失败、清理和关闭事件；URL 只保留 origin 与 pathname，不携带用户信息、查询参数或片段。
- `OnlineDocumentAuthState`：表达当前平台登录态清理结果，不保存 Cookie、令牌或账号信息。

渲染层通过 `ProjectDocsApi` 调用会话的 list/create/get/rename/delete/send/cancel 接口。模型历史由主进程从会话文件生成，最多取最近 12 条已完成消息且总计不超过 40,000 字符，渲染层不再负责提交正式历史。主页面使用项目 ID 和单调请求序号校验每次异步结果，旧项目或旧会话响应不得覆盖当前界面。

正式运行链为：渲染页面 → preload 安全桥 → 主进程会话服务 → 上下文校验 → 工具型文档查询循环 → 本地内容读取或在线正文读取 → OpenAI-compatible 模型 API → 持久化回答、来源和步骤。模型首轮不接收项目正文，只能调用 `list_context_documents`、`search_documents`、`search_document_content` 和 `read_document` 四个只读工具；所有工具参数在主进程校验。本地项目文件同时校验规范化路径与 `realpath` 边界；模型和历史使用移除用户信息、查询参数及片段的展示 URL，完整登记 URL 只留在当前读取任务内存。`OnlineDocumentSessionService` 统一管理 `persist:project-docs-online-docs` 会话、默认拒绝权限策略、登录后原文档验证、Cookie/站点存储刷新和按平台清理；在线预览、认证窗口与隐藏读取窗口不得各自维护独立登录状态。AI 正文读取授权键仍由项目、会话、模型供应商、API 地址和 URL origin 组成，不与网站登录态合并。隐藏页面统一拒绝弹窗、下载、权限请求和未登记页面导航。

智能体输入和运行上限属于主进程契约：问题 8,000 字符、模型响应体 2,000,000 字节、单文档证据 20,000 字符、累计证据 120,000 字符；本地正文搜索单文件 512,000 字节、单轮 4,000,000 字节或 200 个文档且最长 5 秒；页面加载和提取共享 15 秒截止时间。`AgentToolExecutionResult` 区分无证据、元数据证据和正文证据，正文问题未取得正文时返回确定性的证据不足结果，不直接采用模型生成的事实。
