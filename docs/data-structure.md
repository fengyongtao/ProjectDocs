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

智能问答使用独立于 `WorkspaceSettings` 和项目索引的配置文件 `agent-settings.json`。该文件位于 Electron 用户数据目录，保存 API 地址、模型名称和经过系统加密的 API 密钥，不进入项目分享包。

核心契约如下：

- `AgentSettings`：向页面返回 API 地址、模型名称和 `apiKeyConfigured` 状态，不返回密钥明文。
- `UpdateAgentSettingsInput`：接收 API 地址、模型名称及可选的新密钥。
- `AgentScope`：表达 `project`、`directory` 或 `document` 三种问答范围；目录范围包含全部后代目录。
- `AskAgentInput`：保存项目 ID、问答范围、当前问题和受限长度的对话历史。
- `AgentAnswer`：保存模型回答、本次实际使用的来源列表和上下文截断状态。
- `AgentSource`：保存来源文档 ID、标题、项目内路径、是否包含正文及未包含正文的原因。

调用链保持为渲染页面 → preload `ProjectDocsApi` → 主进程 IPC → 智能问答服务。项目内容读取、范围过滤、上下文限制、密钥解密和模型 API 调用均在主进程完成。
