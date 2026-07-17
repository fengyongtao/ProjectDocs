import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  completeTask,
  createInitialState,
  groupOpenTasks,
  openQuickAdd,
  projectTasks,
  setCurrentProject,
  setLayoutMode,
  snoozeTask,
  submitDraft,
  updateDraft,
  validateDraft
} from './prototype-core.mjs';

const NOW = new Date('2026-07-17T06:00:00.000Z');
const FILE_ATTACHMENT = {
  targetType: 'document',
  targetId: 'document-architecture',
  displayNameSnapshot: '系统架构图_v2.pdf',
  pathSnapshot: '设计规范/系统架构图_v2.pdf'
};
const FOLDER_ATTACHMENT = {
  targetType: 'directory',
  targetId: 'directory-models',
  displayNameSnapshot: '三维模型',
  pathSnapshot: '三维模型'
};
const REMOTE_FILE_ATTACHMENT = {
  targetType: 'document',
  targetId: 'document-remote-review',
  displayNameSnapshot: '远程评审资料.pdf',
  pathSnapshot: '\\\\fileserver\\project-share\\远程评审资料.pdf'
};

test('initial state requires every todo to belong to a known project', () => {
  const state = createInitialState(NOW);

  assert.equal(state.currentProjectId, 'nx-8500');
  assert.deepEqual(state.projects.map((project) => project.id), ['nx-8500', 'platform']);
  assert.ok(state.tasks.every((task) => task.projectId));
  assert.ok(state.tasks.every((task) => state.projects.some((project) => project.id === task.projectId)));
});

test('projectTasks returns only the selected project tasks', () => {
  const initial = createInitialState(NOW);
  const switched = setCurrentProject(initial, 'platform');

  assert.equal(switched.currentProjectId, 'platform');
  assert.ok(projectTasks(switched).length > 0);
  assert.ok(projectTasks(switched).every((task) => task.projectId === 'platform'));
  assert.ok(projectTasks(initial, 'nx-8500').every((task) => task.projectId === 'nx-8500'));
});

test('unknown project selection leaves the current project unchanged', () => {
  const initial = createInitialState(NOW);
  const unchanged = setCurrentProject(initial, 'missing-project');

  assert.strictEqual(unchanged, initial);
});

test('global trigger freezes the current project without an attachment', () => {
  const state = openQuickAdd(createInitialState(NOW), { type: 'global' });

  assert.equal(state.quickAdd.open, true);
  assert.equal(state.quickAdd.trigger.type, 'global');
  assert.equal(state.quickAdd.projectId, 'nx-8500');
  assert.equal(state.quickAdd.draft.attachment, null);
  assert.equal(state.quickAdd.notice, '不会读取当前应用内容');
});

test('default and simple modes share tasks and preserve an active draft', () => {
  const opened = updateDraft(openQuickAdd(createInitialState(NOW), { type: 'global' }), { title: '跨模式草稿' });
  const simple = setLayoutMode(opened, 'simple');
  const restored = setLayoutMode(simple, 'default');

  assert.equal(simple.layoutMode, 'simple');
  assert.equal(restored.layoutMode, 'default');
  assert.equal(restored.quickAdd.draft.title, '跨模式草稿');
  assert.equal(restored.quickAdd.projectId, 'nx-8500');
  assert.deepEqual(restored.tasks, opened.tasks);
});

test('project entity trigger freezes one stable attachment snapshot', () => {
  const state = openQuickAdd(createInitialState(NOW), {
    type: 'project-entity',
    attachment: FILE_ATTACHMENT
  });

  assert.equal(state.quickAdd.projectId, 'nx-8500');
  assert.deepEqual(state.quickAdd.draft.attachment, FILE_ATTACHMENT);
  assert.notStrictEqual(state.quickAdd.draft.attachment, FILE_ATTACHMENT);
  assert.equal(state.quickAdd.notice, null);
});

test('stable project attachment may keep a UNC path snapshot for remote display', () => {
  const state = openQuickAdd(createInitialState(NOW), {
    type: 'project-entity',
    attachment: REMOTE_FILE_ATTACHMENT
  });

  assert.deepEqual(state.quickAdd.draft.attachment, REMOTE_FILE_ATTACHMENT);
  assert.deepEqual(state.quickAdd.errors, {});
});

test('project entity trigger rejects values that are not stable project attachment references', () => {
  const invalidAttachments = [
    { ...FILE_ATTACHMENT, targetType: 'folder' },
    { ...FILE_ATTACHMENT, targetId: '' },
    {
      ...FILE_ATTACHMENT,
      targetId: 'C:\\ProjectDocs\\architecture.pdf',
      pathSnapshot: 'C:\\ProjectDocs\\architecture.pdf'
    }
  ];

  for (const attachment of invalidAttachments) {
    const opened = openQuickAdd(createInitialState(NOW), {
      type: 'project-entity',
      attachment
    });
    const edited = updateDraft(opened, { title: 'Review attachment' });
    const result = submitDraft(edited, NOW);

    assert.equal(opened.quickAdd.draft.attachment, null);
    assert.ok(opened.quickAdd.errors.attachment);
    assert.equal(result.tasks.length, edited.tasks.length);
    assert.equal(result.quickAdd.open, true);
    assert.ok(result.quickAdd.errors.attachment);
  }
});

test('repeated trigger preserves the original project and attachment', () => {
  const first = openQuickAdd(createInitialState(NOW), {
    type: 'project-entity',
    attachment: FILE_ATTACHMENT
  });
  const edited = updateDraft(first, { title: '保留这份草稿' });
  const switched = setCurrentProject(edited, 'platform');
  const repeated = openQuickAdd(switched, {
    type: 'project-entity',
    attachment: FOLDER_ATTACHMENT
  });

  assert.equal(repeated.currentProjectId, 'platform');
  assert.equal(repeated.quickAdd.projectId, 'nx-8500');
  assert.equal(repeated.quickAdd.draft.title, '保留这份草稿');
  assert.deepEqual(repeated.quickAdd.draft.attachment, FILE_ATTACHMENT);
  assert.equal(repeated.quickAdd.notice, '已有待办正在编辑');
  assert.equal(repeated.metrics.quickAddOpenCount, 1);
});

test('switching current project does not mutate an open draft', () => {
  const opened = openQuickAdd(createInitialState(NOW), {
    type: 'project-entity',
    attachment: FILE_ATTACHMENT
  });
  const switched = setCurrentProject(opened, 'platform');

  assert.equal(switched.currentProjectId, 'platform');
  assert.equal(switched.quickAdd.projectId, 'nx-8500');
  assert.deepEqual(switched.quickAdd.draft.attachment, FILE_ATTACHMENT);
});

test('draft validation rejects empty content and a past reminder', () => {
  assert.equal(validateDraft({ title: '  ', reminderAt: null }, NOW).title, '请输入待办内容');
  assert.equal(
    validateDraft({ title: '评审文件', reminderAt: '2026-07-17T05:59:00.000Z' }, NOW).reminderAt,
    '提醒时间必须晚于当前时间'
  );
});

test('successful submit uses the frozen project and attachment', () => {
  const opened = openQuickAdd(createInitialState(NOW), {
    type: 'project-entity',
    attachment: FILE_ATTACHMENT
  });
  const edited = updateDraft(opened, {
    title: '  确认材料力学报告关键指标  ',
    reminderAt: '2026-07-17T08:00:00.000Z'
  });
  const switched = setCurrentProject(edited, 'platform');
  const result = submitDraft(switched, NOW);
  const created = result.tasks.at(-1);

  assert.equal(result.tasks.length, edited.tasks.length + 1);
  assert.equal(created.title, '确认材料力学报告关键指标');
  assert.equal(created.status, 'open');
  assert.equal(created.projectId, 'nx-8500');
  assert.equal(created.projectName, 'NX-8500 核心动力系统');
  assert.deepEqual(created.attachment, FILE_ATTACHMENT);
  assert.notStrictEqual(created.attachment, FILE_ATTACHMENT);
  assert.equal(result.quickAdd.open, false);
  assert.equal(result.feedback.kind, 'success');
});

test('directory attachment follows the same freeze and submit contract as a document', () => {
  const opened = openQuickAdd(createInitialState(NOW), {
    type: 'project-entity',
    attachment: FOLDER_ATTACHMENT
  });
  const edited = updateDraft(opened, { title: 'Review model directory' });
  const result = submitDraft(edited, NOW);
  const created = result.tasks.at(-1);

  assert.deepEqual(opened.quickAdd.draft.attachment, FOLDER_ATTACHMENT);
  assert.notStrictEqual(opened.quickAdd.draft.attachment, FOLDER_ATTACHMENT);
  assert.equal(created.projectId, 'nx-8500');
  assert.deepEqual(created.attachment, FOLDER_ATTACHMENT);
  assert.notStrictEqual(created.attachment, opened.quickAdd.draft.attachment);
});

test('submit keeps the draft open when its frozen project no longer exists', () => {
  const opened = openQuickAdd(createInitialState(NOW), {
    type: 'project-entity',
    attachment: FILE_ATTACHMENT
  });
  const edited = updateDraft(opened, { title: 'Review before project removal' });
  const withoutFrozenProject = {
    ...edited,
    projects: edited.projects.filter((project) => project.id !== edited.quickAdd.projectId)
  };
  const result = submitDraft(withoutFrozenProject, NOW);

  assert.equal(result.tasks.length, edited.tasks.length);
  assert.equal(result.nextTodoId, edited.nextTodoId);
  assert.equal(result.metrics.submitCount, edited.metrics.submitCount);
  assert.equal(result.quickAdd.open, true);
  assert.equal(result.quickAdd.projectId, 'nx-8500');
  assert.equal(result.quickAdd.draft.title, 'Review before project removal');
  assert.deepEqual(result.quickAdd.draft.attachment, FILE_ATTACHMENT);
  assert.ok(result.quickAdd.errors.project);
  assert.equal(result.feedback.kind, 'error');
});

test('simulated save failure preserves the frozen project, attachment, and input', () => {
  const opened = openQuickAdd(createInitialState(NOW), {
    type: 'project-entity',
    attachment: FILE_ATTACHMENT
  });
  const edited = updateDraft(opened, {
    title: '保留失败时的内容',
    reminderPreset: 'custom',
    reminderAt: '2026-07-17T08:00:00.000Z'
  });
  const result = submitDraft(edited, NOW, { simulateFailure: true });

  assert.equal(result.tasks.length, edited.tasks.length);
  assert.equal(result.quickAdd.open, true);
  assert.equal(result.quickAdd.projectId, 'nx-8500');
  assert.equal(result.quickAdd.draft.title, '保留失败时的内容');
  assert.equal(result.quickAdd.draft.reminderPreset, 'custom');
  assert.equal(result.quickAdd.draft.reminderAt, '2026-07-17T08:00:00.000Z');
  assert.deepEqual(result.quickAdd.draft.attachment, FILE_ATTACHMENT);
  assert.equal(result.nextTodoId, edited.nextTodoId);
  assert.equal(result.metrics.submitCount, edited.metrics.submitCount);
  assert.ok(result.quickAdd.errors.general);
  assert.equal(result.feedback.kind, 'error');
});

test('complete is project-scoped and idempotent', () => {
  const state = createInitialState(NOW);
  const targetId = state.tasks[0].id;
  const completed = completeTask(state, targetId, NOW);

  assert.equal(completed.tasks.find((task) => task.id === targetId).status, 'completed');
  assert.equal(completed.tasks.filter((task) => task.status === 'completed').length, 1);

  const repeated = completeTask(completed, targetId, new Date('2026-07-17T07:00:00.000Z'));
  assert.strictEqual(repeated, completed);
  assert.equal(
    repeated.tasks.find((task) => task.id === targetId).completedAt,
    completed.tasks.find((task) => task.id === targetId).completedAt
  );

  const switched = setCurrentProject(state, 'platform');
  assert.strictEqual(completeTask(switched, targetId, NOW), switched);
  assert.strictEqual(completeTask(state, 'missing-task', NOW), state);
});

test('snooze updates only an open current-project task with a future valid time', () => {
  const state = createInitialState(NOW);
  const targetId = state.tasks[1].id;
  const reminderAt = '2026-07-18T01:00:00.000Z';
  const snoozed = snoozeTask(state, targetId, reminderAt, NOW);

  assert.equal(snoozed.tasks.find((task) => task.id === targetId).reminderAt, reminderAt);
  assert.equal(snoozed.selectedTaskId, targetId);

  assert.strictEqual(snoozeTask(state, targetId, 'not-a-date', NOW), state);
  assert.strictEqual(snoozeTask(state, targetId, '2026-07-17T05:59:00.000Z', NOW), state);
  assert.strictEqual(snoozeTask(state, 'missing-task', reminderAt, NOW), state);

  const switched = setCurrentProject(state, 'platform');
  assert.strictEqual(snoozeTask(switched, targetId, reminderAt, NOW), switched);

  const completed = completeTask(state, targetId, NOW);
  assert.strictEqual(snoozeTask(completed, targetId, reminderAt, NOW), completed);
});

test('open tasks are grouped as overdue, today, later, and none', () => {
  const tasks = [
    { id: '1', title: '逾期', status: 'open', reminderAt: '2026-07-17T05:00:00.000Z' },
    { id: '2', title: '今天', status: 'open', reminderAt: '2026-07-17T10:00:00.000Z' },
    { id: '3', title: '稍后', status: 'open', reminderAt: '2026-07-18T01:00:00.000Z' },
    { id: '4', title: '无提醒', status: 'open', reminderAt: null },
    { id: '5', title: '已完成', status: 'completed', reminderAt: null },
    { id: '6', title: '非法提醒时间', status: 'open', reminderAt: 'not-a-date' }
  ];
  const groups = groupOpenTasks(tasks, NOW);

  assert.deepEqual(groups.overdue.map((task) => task.id), ['1']);
  assert.deepEqual(groups.today.map((task) => task.id), ['2']);
  assert.deepEqual(groups.later.map((task) => task.id), ['3']);
  assert.deepEqual(groups.none.map((task) => task.id), ['4', '6']);
});

test('prototype HTML exposes the revised layout and project contracts', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  const app = await readFile(new URL('./prototype-app.mjs', import.meta.url), 'utf8');
  const requiredTestIds = [
    'scenario-global',
    'scenario-shell',
    'scenario-repeat',
    'scenario-reminder',
    'scenario-failure',
    'scenario-project-switch',
    'mode-default',
    'mode-simple',
    'default-mode',
    'simple-mode',
    'normal-todo-bell',
    'simple-todo-bell',
    'right-panel',
    'panel-information',
    'panel-todos',
    'project-context-menu',
    'context-add-todo',
    'return-to-documents',
    'simple-add-todo',
    'quick-add',
    'todo-title',
    'reminder-custom',
    'project-attachment',
    'current-project',
    'submit-todo',
    'filter-open',
    'filter-completed'
  ];

  for (const testId of requiredTestIds) {
    assert.match(html, new RegExp(`data-testid=["']${testId}["']`), `missing ${testId}`);
  }

  assert.doesNotMatch(html, /data-testid=["']simple-tab-(documents|todos)["']/);
  assert.doesNotMatch(html, /data-testid=["']open-todo-drawer["']/);
  assert.doesNotMatch(html, /data-testid=["']project-select["']/);
  assert.match(html, />\s*添加待办\s*</);
  assert.match(
    app,
    /button\.dataset\.testid === 'scenario-shell'[\s\S]{0,500}openProjectContextMenu/,
    'scenario shell control must open the context menu before quick add'
  );
});
