# Project-Scoped Todo Prototype Revision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Revise the standalone ProjectDocs todo prototype so todos belong to the current project, a project file or folder can be the single attachment, normal mode opens todos from the right rail in the shared inspector region, and simple mode opens todos from a header bell without peer tabs.

**Architecture:** Keep the prototype isolated under `docs/prototypes/todo-reminder/`. Extend the pure state module with projects, project-scoped task selection, and stable entity attachments; keep DOM rendering in `prototype-app.mjs`; revise the HTML/CSS shell without changing production Electron code. Both layout modes consume the same state and differ only in how they expose the current project's todo surface.

**Tech Stack:** HTML5, vanilla CSS, browser-compatible ES modules, Node `node:test`, Superdesign visual drafts.

## Global Constraints

- Every todo has a required `projectId`; there is no cross-project global todo list in v1.
- A todo has zero or one attachment, referenced by project entity ID, never by an absolute path primary key.
- A ProjectDocs file/folder right-click first opens an object menu; selecting `添加待办` freezes the current project and attachment in the active draft.
- Normal mode uses a right-rail bell and one mutually exclusive right panel; the left rail has no todo entry.
- Simple mode uses a header bell and content replacement; it has no `文档 / 待办` peer tabs.
- Keep the current ProjectDocs color, typography, radius, spacing, and icon rules.
- Do not modify production files under `src/` or `tests/` for this prototype revision.
- Do not run `git commit`; the user-level repository rules require explicit authorization.

---

### Task 1: Project-Scoped State and Attachment Contract

**Files:**
- Modify: `docs/prototypes/todo-reminder/prototype-core.test.mjs`
- Modify: `docs/prototypes/todo-reminder/prototype-core.mjs`

**Interfaces:**
- Produces: `setCurrentProject(state, projectId)`, `projectTasks(state, projectId)`, `openQuickAdd(state, trigger)` with frozen `projectId` and optional attachment.
- Attachment contract: `{ targetType: 'document' | 'directory', targetId: string, displayNameSnapshot: string, pathSnapshot: string }`.

- [ ] **Step 1: Write failing project-isolation tests**

Add assertions that every seed task has `projectId`, switching projects changes `projectTasks`, submitting always uses `quickAdd.projectId`, and repeated triggers preserve the original project and attachment.

```js
const initial = createInitialState(NOW);
assert.ok(initial.tasks.every((task) => task.projectId));
const otherProject = setCurrentProject(initial, 'platform');
assert.ok(projectTasks(otherProject, 'platform').every((task) => task.projectId === 'platform'));

const attachment = {
  targetType: 'document',
  targetId: 'document-architecture',
  displayNameSnapshot: '系统架构图_v2.pdf',
  pathSnapshot: '设计规范/系统架构图_v2.pdf'
};
const opened = openQuickAdd(initial, { type: 'project-entity', attachment });
const repeated = openQuickAdd(updateDraft(opened, { title: '评审架构图' }), {
  type: 'project-entity',
  attachment: { ...attachment, targetId: 'another-document' }
});
assert.equal(repeated.quickAdd.projectId, initial.currentProjectId);
assert.equal(repeated.quickAdd.draft.attachment.targetId, attachment.targetId);
```

- [ ] **Step 2: Run the focused suite and verify RED**

Run: `node --test docs/prototypes/todo-reminder/prototype-core.test.mjs`

Expected: FAIL because project selection and attachment contracts are not implemented.

- [ ] **Step 3: Implement immutable project-scoped state**

Add two seed projects, require `projectId` on tasks, freeze `quickAdd.projectId` at open time, filter visible tasks by current project, and copy the frozen attachment into the submitted task. `setCurrentProject` must not mutate an open draft.

- [ ] **Step 4: Re-run the focused suite and verify GREEN**

Run the same Node command. Expected: all state tests pass with zero failures.

### Task 2: Stable Layout and Context-Menu Contracts

**Files:**
- Modify: `docs/prototypes/todo-reminder/prototype-core.test.mjs`
- Modify: `docs/prototypes/todo-reminder/index.html`

**Interfaces:**
- Produces stable selectors: `normal-todo-bell`, `simple-todo-bell`, `right-panel`, `panel-information`, `panel-todos`, `return-to-documents`, `scenario-project-switch`, `project-attachment`, `current-project`.

- [ ] **Step 1: Extend the HTML contract test**

Replace the old simple-tab expectations with the new bell/panel selectors and assert the left rail no longer owns `open-todo-drawer`.

```js
for (const testId of [
  'normal-todo-bell',
  'simple-todo-bell',
  'right-panel',
  'panel-information',
  'panel-todos',
  'return-to-documents',
  'scenario-project-switch',
  'project-attachment',
  'current-project'
]) {
  assert.match(html, new RegExp(`data-testid=["']${testId}["']`));
}
assert.doesNotMatch(html, /data-testid=["']simple-tab-(documents|todos)["']/);
```

- [ ] **Step 2: Run the suite and verify RED**

Run: `node --test docs/prototypes/todo-reminder/prototype-core.test.mjs`

Expected: FAIL on the new structural selectors.

- [ ] **Step 3: Revise semantic markup**

Remove the normal-mode left todo button, add the bell to the right rail, merge information and todo content into one right panel, remove simple-mode tabs, add the simple header bell, add an explicit todo-view return action, and add file/folder context-menu scenario controls.

- [ ] **Step 4: Run the suite and verify GREEN**

Run the same Node command. Expected: structural and state tests pass.

### Task 3: Rendering, Interaction, and Visual Styling

**Files:**
- Modify: `docs/prototypes/todo-reminder/prototype-app.mjs`
- Modify: `docs/prototypes/todo-reminder/styles.css`

**Interfaces:**
- Consumes: Task 1 state functions and Task 2 selectors.
- Produces: one active normal-mode right panel, one simple-mode content surface, project-filtered task rendering, and project-entity quick add.

- [ ] **Step 1: Wire normal-mode panel selection**

Use one local `rightPanelView: 'information' | 'todos' | null`. The right bell toggles `todos`; selecting information closes todos; `Escape` closes the active right panel without changing the selected document.

- [ ] **Step 2: Wire simple-mode bell navigation**

Default to documents. The header bell opens todos, the return action/second bell press/`Escape` returns to documents, and the bell badge reflects only the current project's open tasks.

- [ ] **Step 3: Wire project context menu and attachment scenarios**

Right-clicking prototype file/folder rows opens a context menu at the pointer. Selecting `添加待办` opens quick add with a frozen attachment; right-click alone must not open the form. Clicking outside, `Escape`, or switching projects closes the menu. Switching the scenario project changes both layouts' project label and list, but not an already-open draft. Replace the optional project selector with a read-only current-project card.

- [ ] **Step 4: Update CSS**

Reuse the existing right panel region at 380–420px, style active bells and count badges, remove tab-row spacing from simple mode, preserve the 420×720 frame, and keep focus-visible/reduced-motion rules.

- [ ] **Step 5: Run state and syntax verification**

Run:

```powershell
node --test docs/prototypes/todo-reminder/prototype-core.test.mjs
node --check docs/prototypes/todo-reminder/prototype-app.mjs
```

Expected: all tests pass and the app module has no syntax errors.

### Task 4: Visual Drafts and Validation Evidence

**Files:**
- Modify: `docs/superpowers/specs/2026-07-17-todo-reminder-prototype-design.md`
- Create: `docs/prototypes/todo-reminder/validation-report.md`
- Update: Superdesign default-mode and simple-mode drafts in the existing project.

**Interfaces:**
- Produces: revised visual previews and a validation report separating prototype evidence from Windows-native unknowns.

- [ ] **Step 1: Update the two Superdesign drafts**

Normal mode must show the right-rail bell and one shared right panel. Simple mode must show the header bell and no peer tabs. Both quick-add states must show a fixed project card and one attachment card.

- [ ] **Step 2: Validate required flows**

Check project switch isolation, file/folder right-click attachment, normal right-panel mutual exclusion, simple bell navigation, repeat-trigger preservation, save failure retention, completion, snooze, notification navigation, and keyboard close/return.

- [ ] **Step 3: Run repository regression checks**

Run:

```powershell
npm test
npm run build
```

Expected: both commands exit successfully.

- [ ] **Step 4: Self-review delivery artifacts**

Search the revised spec, plan, prototype, and validation report for `TBD`, `TODO`, obsolete simple-tab selectors, obsolete left todo entry, optional project wording, and mismatched project/attachment contracts. Fix every hit that is not an intentional test assertion.
