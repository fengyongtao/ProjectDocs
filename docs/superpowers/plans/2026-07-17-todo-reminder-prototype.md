# Todo Reminder Clickable Prototype Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and validate standalone clickable ProjectDocs todo prototypes for both default and simple modes, covering quick capture, context-aware capture, todo management, reminder navigation, error preservation, and keyboard use.

**Architecture:** Keep the deliverable isolated under `docs/prototypes/todo-reminder/`. Put deterministic state transitions and validation in a browser-compatible ES module, keep DOM rendering/event wiring in a separate module, and use a static HTML/CSS shell that reproduces the existing ProjectDocs workbench. Validate pure behavior with Node's built-in test runner, then validate rendered interactions with the in-app browser.

**Tech Stack:** HTML5, vanilla CSS, ES modules, Node `node:test`, browser-based interaction testing.

## Global Constraints

- Do not modify production Electron behavior or existing renderer files.
- Continue ProjectDocs colors, system font stack, 6–8px radii, restrained shadows, and Lucide-style line icons.
- Alt + right-click is context-free and never claims to read the current application.
- Windows file/folder invocation may carry a read-only removable source snapshot.
- Default reminder is `none`; notes, tags, priority, recurrence, and attachments are excluded.
- Keep a single quick-add surface; repeated invocation preserves a non-empty draft.
- Do not execute `git commit` because this repository has no established baseline and the user did not authorize a commit.

---

### Task 1: Prototype State Contract

**Files:**
- Create: `docs/prototypes/todo-reminder/prototype-core.mjs`
- Test: `docs/prototypes/todo-reminder/prototype-core.test.mjs`

**Interfaces:**
- Produces: `createInitialState()`, `setLayoutMode(state, mode)`, `openQuickAdd(state, trigger)`, `updateDraft(state, patch)`, `validateDraft(draft, now)`, `submitDraft(state, now)`, `completeTask(state, taskId)`, `snoozeTask(state, taskId, reminderAt)`, `groupOpenTasks(tasks, now)`.
- Trigger contract: `{ type: 'global' }` or `{ type: 'shell', source: { kind, name, path } }`.

- [ ] **Step 1: Write failing state tests**

Cover these assertions with `node:test`:

```js
assert.equal(validateDraft({ title: '  ', reminderAt: null }, now).title, '请输入待办内容');
assert.equal(validateDraft({ title: '评审', reminderAt: past }, now).reminderAt, '提醒时间必须晚于当前时间');
assert.equal(openQuickAdd(draftState, { type: 'shell', source }).notice, '已有待办正在编辑');
assert.equal(submitDraft(validState, now).tasks.length, validState.tasks.length + 1);
assert.equal(submitDraft(validState, now).quickAdd.open, false);
assert.equal(groupOpenTasks(tasks, now).overdue.length, 1);
```

- [ ] **Step 2: Verify RED**

Run:

```powershell
node --test docs/prototypes/todo-reminder/prototype-core.test.mjs
```

Expected: FAIL because `prototype-core.mjs` does not exist.

- [ ] **Step 3: Implement the minimum state module**

Use immutable state returns. `openQuickAdd` replaces trigger/source only when the current draft title is empty; otherwise it retains the draft and source and sets the existing-draft notice. `submitDraft` validates, returns inline errors without clearing input, or appends exactly one task and closes the surface.

- [ ] **Step 4: Verify GREEN**

Run the same `node --test` command. Expected: all state tests pass with zero failures.

### Task 2: ProjectDocs Visual Shell and Quick Add

**Files:**
- Create: `docs/prototypes/todo-reminder/index.html`
- Create: `docs/prototypes/todo-reminder/styles.css`
- Create: `docs/prototypes/todo-reminder/prototype-app.mjs`

**Interfaces:**
- Consumes: Task 1 state functions.
- Produces stable selectors: `data-testid="scenario-global"`, `scenario-shell`, `scenario-repeat`, `scenario-reminder`, `scenario-failure`, `quick-add`, `todo-title`, `reminder-custom`, `project-select`, `submit-todo`, `todo-drawer`, `filter-open`, `filter-completed`.

- [ ] **Step 1: Add a failing structural check**

Extend the state test file with a read-only HTML contract test that asserts every required `data-testid` exists in `index.html`.

- [ ] **Step 2: Verify RED**

Expected: FAIL because the HTML file and selectors do not exist.

- [ ] **Step 3: Build the static product shell**

Create a prototype lab with two product frames: a 1440×900 default workbench with left rail, project tree, document area and right-side todo drawer; and a 420×720 simple-mode window with a `文档 / 待办` content switch. Both frames use one shared quick-add surface, task state, toast, and simulated Windows notification.

- [ ] **Step 4: Wire interactions**

Render state from `prototype-core.mjs`; handle default/simple mode switching, simple-mode document/todo tabs, scenario buttons, Alt + right-click inside the prototype, shell source display/removal, reminder chips, custom time validation, project selection, submit, retry, filters, completion, snooze, notification navigation, Enter/Ctrl+Enter/Escape, and focus restoration.

- [ ] **Step 5: Verify GREEN**

Run the Node test command and confirm the structural contract and state suite pass.

### Task 3: Browser Interaction and Visual Validation

**Files:**
- Create: `docs/prototypes/todo-reminder/validation-report.md`
- Create: `docs/prototypes/todo-reminder/prototype-overview.png`
- Create: `docs/prototypes/todo-reminder/prototype-quick-add.png`

**Interfaces:**
- Consumes: static prototype served on localhost.
- Produces: reproducible pass/fail evidence and screenshots.

- [ ] **Step 1: Start a local static server**

Serve the workspace without modifying application code. Open the prototype in the in-app browser.

- [ ] **Step 2: Validate core flows**

Automate and record:

1. Empty content keeps submit disabled.
2. Alt + right-click opens a context-free surface with privacy copy.
3. File invocation shows source name/path.
4. Custom past time shows an inline error without losing title.
5. Repeated trigger preserves draft and does not create another surface.
6. Successful submit adds one row and closes quick add.
7. Simulated failure retains all input and exposes retry/copy.
8. Open/completed filters and completion update the list.
9. Reminder notification click selects the intended task.
10. Ctrl+Enter saves and Escape closes in the correct order.
11. Default/simple mode switching preserves draft and tasks.
12. Simple-mode document/todo tabs remain usable at 420×720 and 360×640.

- [ ] **Step 3: Validate visual states**

Capture the drawer overview and shell-context quick-add at 1440×900. Re-check at 1366×768 and 1920×1080 for clipping of primary actions, drawer, and quick-add surface.

- [ ] **Step 4: Write the validation report**

For every scenario record status, observed evidence, remaining limitation, and whether it is an HTML-prototype check or a future packaged-Windows check. Explicitly exclude registry integration, real global mouse hook behavior, DPI-aware native positioning, sleep/resume scheduling, and Windows Action Center activation.

- [ ] **Step 5: Final verification**

Re-run the complete Node test command, scan browser console errors, verify all deliverable files exist, and ensure generated temporary files remain under ignored `.superdesign/tmp/`.
