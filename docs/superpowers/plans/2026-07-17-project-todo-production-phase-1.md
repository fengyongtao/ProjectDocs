# ProjectDocs 项目级待办正式开发第一阶段实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在现有 Electron 应用中交付项目级待办的完整闭环，包括单项目持久化、文件/目录右键创建、独立快捷新增窗、正常/简易模式入口、完成与改期、后台提醒和通知定位。

**Architecture:** 待办正文写入每个项目自己的 `.project-docs/project.json`，主进程 `ProjectFileStore` 是唯一持久化边界，renderer 只通过 preload 暴露的类型化 IPC 调用。快捷新增使用单例无标题栏 `BrowserWindow`；正常模式与简易模式共享同一 `ProjectDetails.todos`，只改变呈现方式。后台提醒使用主进程单定时器调度，并通过持久化 `notifiedAt` 防止重启后重复通知。

**Tech Stack:** Electron、React 18、TypeScript、Lucide React、Vitest、Node 文件系统、Electron Notification。

## Global Constraints

- 每条待办必须有 `projectId`，并只保存在所属项目的 `ProjectDetails.todos` 中。
- 第一阶段没有跨项目总待办、子任务、优先级、周期任务、多附件或项目间迁移。
- 一条待办最多关联一个 `document` 或 `directory` 项目实体；`targetId` 是主键，`pathSnapshot` 只用于显示。
- 本地实体快照使用项目相对路径；远程实体快照允许使用已有 UNC/远程路径。
- ProjectDocs 文件/目录右键只打开原对象菜单；点击菜单中的“添加待办”后才打开快捷新增窗。
- 正常模式使用右侧铃铛和共享辅助面板；简易模式使用右上铃铛和内容区替换，不增加平级 Tab。
- 保存失败保留完整草稿；项目失效、非法附件、过去提醒时间不得写入数据。
- 完成和改期只能操作当前项目内存在且未完成的任务；重复完成和非法改期必须是无副作用失败。
- Windows 资源管理器静态菜单、Windows 11 `IExplorerCommand` 和 Alt＋右键全局助手不属于本计划。
- 不新增日期、状态管理或通知第三方依赖。
- 执行期间不自动 `git commit` 或 `git push`；只有用户再次明确授权后才提交。

---

## 文件结构规划

| 文件 | 职责 |
|---|---|
| `src/shared/types.ts` | 待办、附件、IPC 输入输出公共契约 |
| `src/shared/projectTodos.ts` | 待办校验、迁移、分组和附件解析纯逻辑 |
| `src/main/services/projectFileStore.ts` | 单项目待办持久化、实体附件快照、完成/改期 |
| `src/main/services/todoReminderScheduler.ts` | 单定时器调度、到期聚合、持久化通知标记 |
| `src/main/todoQuickAddWindow.ts` | 单例快捷新增 BrowserWindow 生命周期 |
| `src/main/index.ts` | IPC 编排、通知展示、项目刷新和通知导航 |
| `src/preload/index.ts` | 类型化 IPC 桥接和事件订阅 |
| `src/renderer/src/todos/TodoQuickAddForm.tsx` | Electron 快捷窗和浏览器演示共用录入表单 |
| `src/renderer/src/todos/TodoPanel.tsx` | 当前项目待办/已完成列表、分组、详情动作 |
| `src/renderer/src/todos/todoPresentation.ts` | renderer 纯展示模型和草稿提醒计算 |
| `src/renderer/src/todos/todoQuickAddState.ts` | 快捷新增草稿、重复触发、校验和提交状态纯逻辑 |
| `src/renderer/src/todoQuickAdd.tsx` | 独立快捷新增窗口入口和草稿复用策略 |
| `src/renderer/src/todos.css` | 待办面板、铃铛徽标、快捷窗专属样式 |
| `src/renderer/todo.html` | 快捷新增窗口 Vite HTML 入口 |
| `src/renderer/src/main.tsx` | 正常/简易模式入口、右键菜单和项目刷新编排 |

---

### Task 1: 待办领域契约与纯逻辑

**Files:**
- Create: `src/shared/projectTodos.ts`
- Modify: `src/shared/types.ts`
- Create: `tests/projectTodos.test.ts`
- Modify fixture builders in: `tests/directoryTreePresentation.test.ts`, `tests/documentPreview.test.ts`, `tests/projectSharePackage.test.ts`

**Interfaces:**
- Produces: `ProjectTodo`, `TodoAttachmentRef`, `CreateProjectTodoInput`, `CompleteProjectTodoInput`, `SnoozeProjectTodoInput`, `RemoveTodoAttachmentInput`.
- Produces: `normalizeProjectTodos(value)`, `validateTodoTitle(title)`, `validateFutureReminder(reminderAt, now)`, `groupOpenProjectTodos(todos, now)`, `resolveTodoAttachment(details, attachment)`.

- [ ] **Step 1: 写迁移、校验、分组和附件解析失败测试**

```ts
import { describe, expect, test } from 'vitest';
import {
  groupOpenProjectTodos,
  normalizeProjectTodos,
  resolveTodoAttachment,
  validateFutureReminder
} from '../src/shared/projectTodos';

test('旧项目缺少 todos 时迁移为空数组', () => {
  expect(normalizeProjectTodos(undefined)).toEqual([]);
});

test('过去或非法提醒时间被拒绝', () => {
  const now = new Date('2026-07-17T06:00:00.000Z');
  expect(validateFutureReminder('not-a-date', now)).toBe(false);
  expect(validateFutureReminder('2026-07-17T05:59:00.000Z', now)).toBe(false);
});

test('附件通过稳定实体 ID 解析并允许 UNC 显示快照', () => {
  const resolved = resolveTodoAttachment(detailsWithRemoteDocument, {
    targetType: 'document',
    targetId: 'remote-document',
    displayNameSnapshot: '旧名称.pdf',
    pathSnapshot: '\\\\server\\share\\旧名称.pdf'
  });
  expect(resolved.status).toBe('available');
  expect(resolved.currentPath).toBe('\\\\server\\share\\当前名称.pdf');
});
```

- [ ] **Step 2: 运行测试并确认 RED**

Run: `npx vitest run tests/projectTodos.test.ts`

Expected: FAIL，因为公共类型和 `projectTodos.ts` 尚不存在。

- [ ] **Step 3: 定义公共类型**

在 `ProjectDetails` 中增加必填 `todos: ProjectTodo[]`，并定义：

```ts
export type ProjectTodoStatus = 'open' | 'completed';
export type TodoAttachmentTargetType = 'document' | 'directory';

export interface TodoAttachmentRef {
  targetType: TodoAttachmentTargetType;
  targetId: string;
  displayNameSnapshot: string;
  pathSnapshot: string;
}

export interface ProjectTodo {
  id: string;
  projectId: string;
  title: string;
  status: ProjectTodoStatus;
  reminderAt: string | null;
  attachment: TodoAttachmentRef | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  notifiedAt: string | null;
}

export interface TodoAttachmentInput {
  targetType: TodoAttachmentTargetType;
  targetId: string;
}

export interface CreateProjectTodoInput {
  projectId: string;
  title: string;
  reminderAt: string | null;
  attachment: TodoAttachmentInput | null;
}
```

完成、改期和移除附件使用包含 `projectId`、`todoId` 的输入对象；改期额外包含 `reminderAt`。

- [ ] **Step 4: 实现纯函数并补齐所有 `ProjectDetails` 测试夹具的 `todos: []`**

`normalizeProjectTodos` 只保留结构合法且 `projectId`、`id`、`title` 非空的记录；未知状态丢弃，缺失的 `attachment`、`completedAt`、`notifiedAt` 归一为 `null`。`groupOpenProjectTodos` 输出 `overdue`、`today`、`later`、`none` 四组，非法日期进入 `none`，避免任务消失。

- [ ] **Step 5: 运行聚焦测试并确认 GREEN**

Run: `npx vitest run tests/projectTodos.test.ts tests/directoryTreePresentation.test.ts tests/documentPreview.test.ts tests/projectSharePackage.test.ts`

Expected: 所有测试通过，TypeScript 夹具无缺失字段。

---

### Task 2: ProjectFileStore 迁移与待办持久化

**Files:**
- Modify: `src/main/services/projectFileStore.ts`
- Modify: `tests/projectFileStore.test.ts`

**Interfaces:**
- Consumes: Task 1 公共类型和校验函数。
- Produces: `createTodo(input)`, `completeTodo(input)`, `snoozeTodo(input)`, `removeTodoAttachment(input)`, `markTodosNotified(projectId, todoIds, notifiedAt)`.

- [ ] **Step 1: 写真实临时项目目录上的失败测试**

覆盖以下行为，每个行为使用独立测试：

```ts
test('loadProject migrates missing todos and persists the migration', async () => {
  const metadata = await createLegacyProjectWithoutTodos();
  const details = await store.loadProject(metadata.project.id);
  expect(details.todos).toEqual([]);
  expect(JSON.parse(await readFile(metadata.metadataPath, 'utf8')).todos).toEqual([]);
});

test('createTodo resolves a directory attachment snapshot from the current entity', async () => {
  const result = await store.createTodo({
    projectId,
    title: '检查三维模型',
    reminderAt: null,
    attachment: { targetType: 'directory', targetId: directoryId }
  });
  expect(result.todos.at(-1)?.attachment?.targetId).toBe(directoryId);
});

test('complete and snooze reject cross-project or completed tasks without writing', async () => {
  await expect(store.completeTodo({ projectId: otherProjectId, todoId })).rejects.toThrow('待办不属于当前项目');
  await store.completeTodo({ projectId, todoId });
  await expect(store.snoozeTodo({ projectId, todoId, reminderAt: future })).rejects.toThrow('待办已完成');
});
```

同时覆盖：空标题、过去时间、未知实体、类型与实体不匹配、远程 UNC 快照、附件删除后任务保留、改期重置 `notifiedAt`、重复完成不覆盖第一次 `completedAt`。

- [ ] **Step 2: 运行聚焦测试并确认 RED**

Run: `npx vitest run tests/projectFileStore.test.ts -t "todo|待办|todos"`

Expected: FAIL，因为存储方法尚不存在且旧项目未迁移。

- [ ] **Step 3: 实现迁移与附件快照生成**

`createProject` 写入 `todos: []`。`loadProject` 检测原 JSON 是否缺少或含非法 `todos`，归一化后调用现有 `writeProject` 持久化迁移。附件快照必须由 store 根据 `targetId` 生成：

```ts
function createTodoAttachment(details: ProjectDetails, input: TodoAttachmentInput): TodoAttachmentRef {
  if (input.targetType === 'document') {
    const document = findDocument(details, input.targetId);
    return {
      targetType: 'document',
      targetId: document.id,
      displayNameSnapshot: document.title,
      pathSnapshot: document.storageType === 'RemoteFile'
        ? document.originalPath ?? document.projectRelativePath
        : document.projectRelativePath
    };
  }
  const directory = findTreeNode(details, input.targetId);
  return {
    targetType: 'directory',
    targetId: directory.id,
    displayNameSnapshot: directory.name,
    pathSnapshot: directory.directoryKind === 'remote'
      ? directory.remotePath ?? directory.relativePath
      : directory.relativePath
  };
}
```

- [ ] **Step 4: 实现不可变业务规则和原子写入路径**

每个方法先 `loadProject`，再校验并修改局部 `details`，最后只调用一次 `writeProject`。写入抛错时不得返回成功结果；由于每次操作从磁盘重新加载，不保留未落盘的共享内存状态。`snoozeTodo` 只接受未来时间并设置 `status: 'open'`、`notifiedAt: null`，但不得复活已完成任务。

- [ ] **Step 5: 运行聚焦测试并确认 GREEN**

Run: `npx vitest run tests/projectFileStore.test.ts tests/projectTodos.test.ts`

Expected: 待办存储、迁移和现有文件操作测试全部通过。

---

### Task 3: IPC、Preload 与浏览器演示契约

**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/main/index.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/projectDocsClient.ts`
- Modify: `tests/rendererApiClient.test.ts`
- Create: `tests/todoIpcContract.test.ts`

**Interfaces:**
- Produces API: `createTodo`, `completeTodo`, `snoozeTodo`, `removeTodoAttachment`, `openTodoQuickAdd`, `closeTodoQuickAdd`.
- Produces events: `onProjectDetailsChanged(listener)`, `onTodoQuickAddRequest(listener)`, `onTodoNavigationRequested(listener)`.

- [ ] **Step 1: 写 IPC 对称性失败测试**

测试 `ProjectDocsApi`、preload 和 main handler 使用完全一致的通道：

```ts
expect(preloadSource).toContain("ipcRenderer.invoke('todo:create', input)");
expect(mainSource).toContain("ipcMain.handle('todo:create'");
expect(preloadSource).toContain("ipcRenderer.on('project:details-changed'");
expect(browserClientSource).toContain('createTodo: async (input) =>');
```

- [ ] **Step 2: 运行测试并确认 RED**

Run: `npx vitest run tests/rendererApiClient.test.ts tests/todoIpcContract.test.ts`

Expected: FAIL，缺少待办 API 和事件。

- [ ] **Step 3: 扩展类型化 API 与 preload**

所有 mutation 返回最新 `ProjectDetails`。`ProjectDetailsChangedEvent` 只包含 `{ projectId: string }`，主 renderer 收到当前项目事件后重新 `openProject(projectId)`，不跨进程传递大对象。

- [ ] **Step 4: 注册 main IPC 并统一发送项目变更事件**

每个待办 mutation 成功后执行：

```ts
function emitProjectDetailsChanged(projectId: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('project:details-changed', { projectId });
  }
}
```

非法 sender、项目或输入错误继续抛给调用方，不吞异常。浏览器演示 API 使用同一公共校验规则并修改内存中的 `ProjectDetails.todos`。

- [ ] **Step 5: 运行 IPC 契约测试并确认 GREEN**

Run: `npx vitest run tests/rendererApiClient.test.ts tests/todoIpcContract.test.ts`

Expected: API、preload、main 和 browser-demo 契约全部对称。

---

### Task 4: 单例快捷新增窗口

**Files:**
- Create: `src/main/todoQuickAddWindow.ts`
- Modify: `src/main/index.ts`
- Modify: `electron.vite.config.ts`
- Create: `src/renderer/todo.html`
- Create: `src/renderer/src/todos/TodoQuickAddForm.tsx`
- Create: `src/renderer/src/todos/todoQuickAddState.ts`
- Create: `src/renderer/src/todoQuickAdd.tsx`
- Create: `src/renderer/src/todos.css`
- Create: `tests/todoQuickAddWindow.test.ts`
- Create: `tests/todoQuickAddState.test.ts`

**Interfaces:**
- Consumes: `TodoQuickAddOpenRequest { projectId, projectNameSnapshot, attachment }` 和 `ProjectDocsApi.createTodo`。
- Produces: `ensureTodoQuickAddWindow()`, `openTodoQuickAddWindow(request, point?)`, `closeTodoQuickAddWindow()`。

- [ ] **Step 1: 写窗口策略与表单纯交互失败测试**

窗口策略测试覆盖：单例复用、无标题栏、420–440px 宽度和关闭时隐藏。纯状态测试覆盖：重复空草稿替换上下文、重复非空草稿保留原项目/附件、空标题禁用、过去时间报错、失败保留输入和 `Ctrl+Enter` 提交意图。React 组件只消费已测试的纯状态函数；当前 Vitest 使用 Node 环境且项目不引入 DOM 测试依赖。

- [ ] **Step 2: 运行测试并确认 RED**

Run: `npx vitest run tests/todoQuickAddWindow.test.ts tests/todoQuickAddState.test.ts`

Expected: FAIL，因为窗口策略和表单组件不存在。

- [ ] **Step 3: 实现单例 BrowserWindow 生命周期**

窗口选项必须为 `show: false`、`frame: false`、`resizable: false`、`skipTaskbar: true`、`alwaysOnTop: true`，使用现有 preload。窗口关闭事件改为 `preventDefault()` + `hide()`；应用退出时允许真实销毁。打开时将物理屏幕点约束到 `screen.getDisplayNearestPoint(point).workArea` 内。

- [ ] **Step 4: 实现共享表单和独立 renderer 入口**

`todoQuickAddState.ts` 导出 `createTodoQuickAddState`、`applyTodoQuickAddRequest`、`updateTodoQuickAddDraft`、`validateTodoQuickAddDraft` 和 `markTodoQuickAddSaveFailed`。`TodoQuickAddForm` 只接收状态与回调，不直接调用 Electron。`todoQuickAdd.tsx` 负责订阅 `onTodoQuickAddRequest`、保存草稿和调用 API。已有草稿的判断为标题非空、提醒非空或附件未移除；再次请求时保留原 `projectId` 和附件并显示“已有待办正在编辑”。

- [ ] **Step 5: 配置 Vite 多页面入口并验证 GREEN**

Run: `npx vitest run tests/todoQuickAddWindow.test.ts tests/todoQuickAddState.test.ts && npm run build`

Expected: 窗口策略测试通过，构建产出 `todo.html` 和对应 renderer bundle。

---

### Task 5: 正常/简易模式待办界面与右键入口

**Files:**
- Create: `src/renderer/src/todos/TodoPanel.tsx`
- Create: `src/renderer/src/todos/todoPresentation.ts`
- Modify: `src/renderer/src/main.tsx`
- Modify: `src/renderer/src/styles.css`
- Modify: `tests/rendererInteractionPolicy.test.ts`
- Modify: `tests/rendererLayoutPolicy.test.ts`
- Create: `tests/todoPresentation.test.ts`

**Interfaces:**
- Consumes: 当前 `ProjectDetails.todos`、Task 3 API、Task 4 快捷窗。
- Produces: `RightPanelView = 'information' | 'todos'`, `SimpleContentView = 'documents' | 'todos'`, `TodoPanel`。

- [ ] **Step 1: 写展示模型与结构失败测试**

测试只统计当前项目的未完成/逾期任务，正常模式右侧轨包含铃铛且左轨不包含待办入口，信息/待办共用 `INSPECTOR_PANEL_ID`，简易模式铃铛位于设置前且不存在待办 Tab。ContextMenu 的目录和文档分支都必须包含“添加待办”。

- [ ] **Step 2: 运行测试并确认 RED**

Run: `npx vitest run tests/todoPresentation.test.ts tests/rendererInteractionPolicy.test.ts tests/rendererLayoutPolicy.test.ts`

Expected: FAIL，正式 renderer 尚无待办入口和面板。

- [ ] **Step 3: 实现 TodoPanel 和正常模式共享右侧面板**

正常模式保留现有 `inspectorOpen` 持久化字段，但增加本地 `rightPanelView`。信息按钮切换 `information/null`；铃铛切换 `todos/information`。面板标题、筛选、分组、完成和改期都只使用 `activeProject.todos`。完成/改期成功后使用 API 返回值调用现有 `applyProjectDetails`。

- [ ] **Step 4: 实现简易模式内容替换**

增加 `simpleContentView`，默认 `documents`。铃铛打开 `todos` 并关闭项目列表；“返回文档”、第二次铃铛和 `Esc` 返回 `documents`。独立 52×214 工具坞不增加待办入口。

- [ ] **Step 5: 扩展目录/文档 ContextMenu**

在“在文件管理器中打开”之后、“重命名”之前增加：

```tsx
<button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onAddTodo(...))}>
  <BellPlus size={14} />
  添加待办
</button>
```

目录传 `{ targetType: 'directory', targetId: directoryId }`，文档传 `{ targetType: 'document', targetId: documentId }`。右键本身不得调用 `openTodoQuickAdd`。

- [ ] **Step 6: 接入快捷新增、项目刷新和浏览器演示回退**

Electron 模式调用 Task 3 `openTodoQuickAdd`；browser-demo 模式在主 renderer 内复用 `TodoQuickAddForm` 作为浮层。订阅 `onProjectDetailsChanged`，仅在事件项目等于当前项目时刷新；草稿归属由快捷窗冻结，不随主窗口项目切换。

- [ ] **Step 7: 实现样式并确认 GREEN**

右侧共享面板宽度使用 400px；铃铛徽标、逾期危险色、列表、空状态、焦点环和 420×720 简易布局沿用现有变量。运行：

`npx vitest run tests/todoPresentation.test.ts tests/rendererInteractionPolicy.test.ts tests/rendererLayoutPolicy.test.ts`

Expected: 展示、结构和现有布局测试全部通过。

---

### Task 6: 后台提醒、聚合通知与任务定位

**Files:**
- Create: `src/main/services/todoReminderScheduler.ts`
- Modify: `src/main/index.ts`
- Modify: `src/shared/types.ts`
- Modify: `src/preload/index.ts`
- Modify: `src/renderer/src/main.tsx`
- Create: `tests/todoReminderScheduler.test.ts`
- Modify: `tests/mainWindowTrayPolicy.test.ts`

**Interfaces:**
- Produces: `TodoReminderScheduler.start()`, `refresh()`, `stop()`。
- Produces event: `TodoNavigationTarget { projectId, todoId }` via `todo:navigate`。

- [ ] **Step 1: 写可注入时钟的调度器失败测试**

使用 fake timer 和依赖注入覆盖：只保留一个下一到期计时器、到期单任务通知、多任务摘要通知、`notifiedAt` 防重复、改期后重新调度、休眠/系统时间跳变后立即补偿、`stop` 清理计时器。

- [ ] **Step 2: 运行测试并确认 RED**

Run: `npx vitest run tests/todoReminderScheduler.test.ts`

Expected: FAIL，调度器不存在。

- [ ] **Step 3: 实现主进程单定时器调度器**

调度器依赖 `loadCandidates()`、`markNotified()`、`notify()`、`now()` 和 `setTimer()`，不直接依赖 Electron，保证纯单元测试。每次只设置最近提醒的一个 timer；唤醒后重新扫描，聚合所有 `reminderAt <= now && !notifiedAt && status === 'open'` 任务。

- [ ] **Step 4: 接入 Electron Notification**

单条通知显示任务内容；多条显示“有 N 条待办已到期”。点击后调用 `showMainWindowFromTray()` 并向主 renderer 发送 `todo:navigate`。所有待办 mutation、项目切换、应用启动和 resume 事件调用 `scheduler.refresh()`。

- [ ] **Step 5: 实现 renderer 导航定位**

收到 `{ projectId, todoId }` 后：若项目不同先 `openProject(projectId)`，然后正常模式打开右侧待办面板，简易模式切换待办内容，筛选设为未完成并选中目标。找不到项目或任务时显示可追踪错误，不定位到其他项目的同名任务。

- [ ] **Step 6: 运行调度与窗口测试并确认 GREEN**

Run: `npx vitest run tests/todoReminderScheduler.test.ts tests/mainWindowTrayPolicy.test.ts tests/todoIpcContract.test.ts`

Expected: 调度、通知导航和托盘行为测试全部通过。

---

### Task 7: 分享契约、全量回归与交付文档

**Files:**
- Modify: `tests/projectSharePackage.test.ts`
- Modify: `docs/data-structure.md`
- Modify: `docs/requirements.md`
- Modify: `docs/superpowers/specs/2026-07-17-todo-reminder-prototype-design.md` only where production behavior differs from prototype wording

**Interfaces:**
- Consumes: Tasks 1–6 全部功能。
- Produces: 可构建、可测试、文档同步的第一阶段正式功能。

- [ ] **Step 1: 写分享包待办持久性测试**

创建包含 `todos`、本地附件快照和远程 UNC 快照的临时项目，生成分享包，读取 ZIP 内 `.project-docs/project.json`，断言待办正文、`projectId`、稳定实体 ID 和快照完整，且没有复制远程实际内容。

- [ ] **Step 2: 运行分享测试并确认 RED 或现有行为证据**

Run: `npx vitest run tests/projectSharePackage.test.ts`

Expected: 如果当前整项目打包已自然包含字段，新增测试可以直接通过；此处记录为既有契约验证，不为制造 RED 而修改生产代码。

- [ ] **Step 3: 更新交付文档**

`docs/data-structure.md` 增加 `ProjectDetails.todos` JSON 字段、迁移默认值和附件引用说明；`docs/requirements.md` 增加入口、双模式、提醒和明确排除项。文档只描述已经实现并验证的第一阶段，不宣称 Windows Shell 或 Alt＋右键已经完成。

- [ ] **Step 4: 运行全量验证**

Run:

```powershell
npm test
npm run build
node --test docs/prototypes/todo-reminder/prototype-core.test.mjs
node --check docs/prototypes/todo-reminder/prototype-app.mjs
```

Expected: Vitest 0 失败、TypeScript/Electron Vite 构建成功、原型专项测试 0 失败、原型脚本语法检查成功。

- [ ] **Step 5: 执行静态交付检查**

Run:

```powershell
rg -n "TBD|TODO|simple-tab|open-todo-drawer|targetType: 'folder'" src tests docs
git diff --check
git status --short
```

Expected: 无未解释占位符、无旧入口契约、无空白错误；状态中只包含本功能计划内文件。

- [ ] **Step 6: 人工验收清单**

在 Electron 开发运行中逐项验证：文件与目录右键两步链路、正常模式信息/待办互斥、简易模式铃铛往返、草稿期间项目切换、保存失败重试、完成、合法/非法改期、附件重命名/删除、远程离线、到期通知点击定位、1366×768 与 420×720 主操作可见。

---

## 后续独立阶段

第一阶段验收后再分别编写和执行：

1. **Windows 传统 Shell 菜单计划**：稳定每用户安装、静态 verb、冷/热启动参数、单实例转发、卸载清理。
2. **Alt＋右键助手技术计划**：独立 sidecar、失败放行、命名管道安全、多屏 DPI、休眠恢复和安全桌面边界。
3. **Windows 11 首层菜单评估**：仅在传统菜单采用率不足时评估 `IExplorerCommand` 与应用身份。
