import {
  closeQuickAdd,
  completeTask,
  createInitialState,
  groupOpenTasks,
  openQuickAdd,
  projectTasks,
  setCurrentProject,
  setLayoutMode,
  setSimpleView,
  snoozeTask,
  submitDraft,
  updateDraft,
  validateDraft
} from './prototype-core.mjs';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const elements = {
  defaultMode: $('[data-testid="default-mode"]'),
  simpleMode: $('[data-testid="simple-mode"]'),
  rightPanel: $('[data-testid="right-panel"]'),
  informationPanel: $('[data-testid="panel-information"]'),
  todoPanel: $('[data-testid="panel-todos"]'),
  normalTodoBell: $('[data-testid="normal-todo-bell"]'),
  simpleTodoBell: $('[data-testid="simple-todo-bell"]'),
  returnToDocuments: $('[data-testid="return-to-documents"]'),
  defaultTaskList: $('#default-task-list'),
  simpleTaskList: $('#simple-task-list'),
  simpleDocuments: $('#simple-documents'),
  simpleTodos: $('#simple-todos'),
  contextMenu: $('[data-testid="project-context-menu"]'),
  contextAddTodo: $('[data-testid="context-add-todo"]'),
  contextTargetName: $('#context-target-name'),
  contextTargetPath: $('#context-target-path'),
  quickAdd: $('[data-testid="quick-add"]'),
  form: $('#quick-add-form'),
  title: $('[data-testid="todo-title"]'),
  reminderCustom: $('[data-testid="reminder-custom"]'),
  submit: $('[data-testid="submit-todo"]'),
  notice: $('#draft-notice'),
  sourceCard: $('#source-card'),
  sourceName: $('#source-name'),
  sourcePath: $('#source-path'),
  quickProjectName: $('#quick-project-name'),
  customTime: $('#custom-time'),
  titleError: $('#title-error'),
  reminderError: $('#reminder-error'),
  generalError: $('#general-error'),
  errorActions: $('#error-actions'),
  entryLabel: $('#quick-entry-label'),
  notification: $('#windows-notification'),
  toast: $('#toast')
};

const PROJECT_ENTITIES = {
  'nx-8500': {
    currentDocument: '系统架构图_v2.pdf',
    currentPath: '/NX-8500 核心动力系统/设计规范',
    'primary-folder': { targetType: 'directory', targetId: 'folder-design-spec', displayNameSnapshot: '设计规范', pathSnapshot: '设计规范' },
    'primary-document': { targetType: 'document', targetId: 'document-architecture', displayNameSnapshot: '系统架构图_v2.pdf', pathSnapshot: '设计规范/系统架构图_v2.pdf' },
    'secondary-document': { targetType: 'document', targetId: 'document-mechanics', displayNameSnapshot: '材料力学分析报告.docx', pathSnapshot: '设计规范/材料力学分析报告.docx' },
    'secondary-folder': { targetType: 'directory', targetId: 'folder-models', displayNameSnapshot: '三维模型', pathSnapshot: '三维模型' },
    'tertiary-folder': { targetType: 'directory', targetId: 'folder-test-data', displayNameSnapshot: '测试数据', pathSnapshot: '测试数据' }
  },
  platform: {
    currentDocument: '平台发布说明_v1.pdf',
    currentPath: '/钢结构一体化平台/发布资料',
    'primary-folder': { targetType: 'directory', targetId: 'folder-release', displayNameSnapshot: '发布资料', pathSnapshot: '发布资料' },
    'primary-document': { targetType: 'document', targetId: 'document-release-notes', displayNameSnapshot: '平台发布说明_v1.pdf', pathSnapshot: '发布资料/平台发布说明_v1.pdf' },
    'secondary-document': { targetType: 'document', targetId: 'document-requirements', displayNameSnapshot: '平台需求清单.docx', pathSnapshot: '需求管理/平台需求清单.docx' },
    'secondary-folder': { targetType: 'directory', targetId: 'folder-components', displayNameSnapshot: '组件模型', pathSnapshot: '组件模型' },
    'tertiary-folder': { targetType: 'directory', targetId: 'folder-integration', displayNameSnapshot: '集成测试', pathSnapshot: '集成测试' }
  }
};

let state = createInitialState();
let rightPanelView = 'information';
let contextMenuState = null;
let quickAddPoint = null;
let quickAddReturnFocus = null;
let failNextSave = false;
let saveLocked = false;
let toastTimer = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function icon(id, className = '') {
  return `<svg class="${className}" aria-hidden="true"><use href="#${id}"></use></svg>`;
}

function currentProject() {
  return state.projects.find((project) => project.id === state.currentProjectId);
}

function projectName(projectId) {
  return state.projects.find((project) => project.id === projectId)?.name ?? '未知项目';
}

function currentEntities() {
  return PROJECT_ENTITIES[state.currentProjectId] ?? PROJECT_ENTITIES['nx-8500'];
}

function toLocalInputValue(isoValue) {
  if (!isoValue) return '';
  const date = new Date(isoValue);
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function localReminderLabel(isoValue) {
  if (!isoValue) return '不提醒';
  const date = new Date(isoValue);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDelta = Math.round((target - today) / 86_400_000);
  const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  if (date < now) return `已逾期 · ${time}`;
  if (dayDelta === 0) return `今天 ${time}`;
  if (dayDelta === 1) return `明天 ${time}`;
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

function showToast(message, kind = 'success') {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.dataset.kind = kind;
  elements.toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    elements.toast.hidden = true;
  }, 2800);
}

function taskMarkup(task, compact) {
  const selected = task.id === state.selectedTaskId;
  const overdue = task.status === 'open' && task.reminderAt && new Date(task.reminderAt) < new Date();
  const attachment = task.attachment
    ? `<div class="task-source">${icon(task.attachment.targetType === 'directory' ? 'i-folder' : 'i-file')}<span title="${escapeHtml(task.attachment.pathSnapshot)}">${escapeHtml(task.attachment.displayNameSnapshot)}</span></div>`
    : '';
  const detail = selected && !compact
    ? `<div class="task-detail" data-testid="task-detail-${escapeHtml(task.id)}">
        ${attachment || '<div class="task-source muted">未关联项目文件或文件夹</div>'}
        <div class="task-detail-actions">
          ${task.status === 'open' ? `<button type="button" class="ghost-button compact" data-action="complete-task" data-task-id="${escapeHtml(task.id)}">${icon('i-check')}完成</button>
          <button type="button" class="ghost-button compact" data-action="snooze-task" data-task-id="${escapeHtml(task.id)}" data-minutes="10">10 分钟后</button>
          <button type="button" class="ghost-button compact" data-action="snooze-task" data-task-id="${escapeHtml(task.id)}" data-minutes="60">1 小时后</button>` : '<span class="completed-note">已归档到完成列表</span>'}
        </div>
      </div>`
    : '';

  return `
    <article class="task-card${selected ? ' selected' : ''}${task.status === 'completed' ? ' completed' : ''}" data-task-id="${escapeHtml(task.id)}" data-testid="task-${escapeHtml(task.id)}">
      <button class="task-check" type="button" data-action="${task.status === 'open' ? 'complete-task' : 'select-task'}" data-task-id="${escapeHtml(task.id)}" aria-label="${task.status === 'open' ? '完成' : '查看'}：${escapeHtml(task.title)}">${task.status === 'completed' ? icon('i-check') : ''}</button>
      <button class="task-main" type="button" data-action="select-task" data-task-id="${escapeHtml(task.id)}">
        <strong>${escapeHtml(task.title)}</strong>
        <span class="task-meta ${overdue ? 'overdue' : ''}">${icon('i-clock')}${escapeHtml(localReminderLabel(task.reminderAt))}</span>
      </button>
      <button class="task-more" type="button" data-action="select-task" data-task-id="${escapeHtml(task.id)}" aria-label="查看待办详情">${icon('i-more')}</button>
      ${detail}
    </article>`;
}

function groupMarkup(title, tasks, groupKey, compact) {
  if (!tasks.length) return '';
  return `<section class="task-group" data-group="${groupKey}"><header><span>${escapeHtml(title)}</span><small>${tasks.length}</small></header>${tasks.map((task) => taskMarkup(task, compact)).join('')}</section>`;
}

function emptyMarkup(filter) {
  const completed = filter === 'completed';
  return `<div class="empty-tasks">${icon(completed ? 'i-check' : 'i-todo')}<strong>${completed ? '还没有已完成待办' : '当前项目待办已清空'}</strong><span>${completed ? '当前项目完成的事项会保留在这里' : '点击“新建”记录下一件事'}</span></div>`;
}

function taskListMarkup(compact = false) {
  const tasks = projectTasks(state);
  if (state.filter === 'completed') {
    const completed = tasks.filter((task) => task.status === 'completed').reverse();
    return completed.length ? groupMarkup('已完成', completed, 'completed', compact) : emptyMarkup('completed');
  }

  const groups = groupOpenTasks(tasks);
  const markup = [
    groupMarkup('已逾期', groups.overdue, 'overdue', compact),
    groupMarkup('今天', groups.today, 'today', compact),
    groupMarkup('即将提醒', groups.later, 'later', compact),
    groupMarkup('无提醒', groups.none, 'none', compact)
  ].join('');
  return markup || emptyMarkup('open');
}

function renderProjectContext() {
  const project = currentProject();
  const entities = currentEntities();
  $$('[data-project-name]').forEach((node) => {
    node.textContent = project.name;
    if (node.matches('[title]')) node.title = project.name;
  });
  $('[data-current-document]').textContent = entities.currentDocument;
  $('[data-current-path]').textContent = entities.currentPath;

  $$('[data-project-entity]').forEach((row) => {
    const entity = entities[row.dataset.entityKey];
    if (!entity) return;
    row.dataset.targetType = entity.targetType;
    row.dataset.targetId = entity.targetId;
    row.dataset.displayNameSnapshot = entity.displayNameSnapshot;
    row.dataset.pathSnapshot = entity.pathSnapshot;
    row.title = `右键打开菜单 · ${entity.displayNameSnapshot}`;
    $('[data-entity-label]', row).textContent = entity.displayNameSnapshot;
  });

  const switchButton = $('[data-testid="scenario-project-switch"]');
  switchButton.textContent = `切换项目（当前：${project.name}）`;
}

function renderCountsAndFilters() {
  const tasks = projectTasks(state);
  const openTasks = tasks.filter((task) => task.status === 'open');
  const overdueCount = openTasks.filter((task) => task.reminderAt && new Date(task.reminderAt) < new Date()).length;
  for (const id of ['#normal-open-count', '#panel-open-count', '#simple-bell-count', '#simple-open-count']) {
    const count = $(id);
    if (!count) continue;
    count.textContent = String(openTasks.length);
    count.hidden = openTasks.length === 0;
  }

  const overdueLabel = overdueCount ? `，其中 ${overdueCount} 项逾期` : '';
  const bellLabel = `${currentProject().name}：${openTasks.length} 项未完成${overdueLabel}`;
  elements.normalTodoBell.setAttribute('aria-label', `${bellLabel}，${rightPanelView === 'todos' ? '返回信息栏' : '打开待办'}`);
  elements.simpleTodoBell.setAttribute('aria-label', `${bellLabel}，${state.simpleView === 'todos' ? '返回文档' : '打开待办'}`);

  $$('[data-testid="filter-open"], [data-testid="filter-completed"], [data-filter]').forEach((button) => {
    const filter = button.dataset.filter ?? (button.dataset.testid === 'filter-completed' ? 'completed' : 'open');
    const active = filter === state.filter;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function renderTasks() {
  elements.defaultTaskList.innerHTML = taskListMarkup(false);
  elements.simpleTaskList.innerHTML = taskListMarkup(true);
  renderCountsAndFilters();
}

function renderMode() {
  const isDefault = state.layoutMode === 'default';
  const normalTodosOpen = rightPanelView === 'todos';
  const simpleTodosOpen = state.simpleView === 'todos';
  elements.defaultMode.hidden = !isDefault;
  elements.simpleMode.hidden = isDefault;
  elements.informationPanel.hidden = normalTodosOpen;
  elements.todoPanel.hidden = !normalTodosOpen;
  elements.normalTodoBell.classList.toggle('active', normalTodosOpen);
  elements.normalTodoBell.setAttribute('aria-pressed', String(normalTodosOpen));
  elements.normalTodoBell.setAttribute('aria-expanded', String(normalTodosOpen));

  $('[data-testid="mode-default"]').classList.toggle('active', isDefault);
  $('[data-testid="mode-default"]').setAttribute('aria-pressed', String(isDefault));
  $('[data-testid="mode-simple"]').classList.toggle('active', !isDefault);
  $('[data-testid="mode-simple"]').setAttribute('aria-pressed', String(!isDefault));

  elements.simpleDocuments.hidden = simpleTodosOpen;
  elements.simpleTodos.hidden = !simpleTodosOpen;
  elements.simpleTodoBell.classList.toggle('active', simpleTodosOpen);
  elements.simpleTodoBell.setAttribute('aria-pressed', String(simpleTodosOpen));
  elements.simpleTodoBell.setAttribute('aria-expanded', String(simpleTodosOpen));
}

function updateFormStatus() {
  const liveErrors = validateDraft(state.quickAdd.draft);
  const errors = { ...liveErrors, ...state.quickAdd.errors };
  const showTitleError = Boolean(state.quickAdd.errors.title);
  elements.titleError.textContent = showTitleError ? errors.title : '';
  elements.reminderError.textContent = errors.reminderAt ?? '';
  elements.title.setAttribute('aria-invalid', String(showTitleError));
  elements.title.setAttribute('aria-describedby', 'title-error');
  elements.reminderCustom.setAttribute('aria-invalid', String(Boolean(errors.reminderAt)));
  elements.reminderCustom.setAttribute('aria-describedby', 'reminder-error');
  elements.title.closest('.field').classList.toggle('invalid', showTitleError);
  elements.customTime.classList.toggle('invalid', Boolean(errors.reminderAt));
  const hasBlockingContextError = Boolean(errors.project || errors.attachment);
  elements.submit.disabled = saveLocked || Object.keys(liveErrors).length > 0 || hasBlockingContextError;
  elements.submit.querySelector('span').textContent = saveLocked ? '正在保存...' : '添加待办';
}

function entryLabel(trigger) {
  if (trigger.type === 'shell') return '来自 Windows 文件右键 · 已映射到当前项目';
  if (trigger.type === 'project-entity') return '来自项目目录右键';
  if (trigger.type === 'app') return '来自当前项目';
  return 'Alt＋右键快捷添加';
}

function positionContextMenu() {
  if (!contextMenuState || elements.contextMenu.hidden) return;
  const margin = 8;
  const rect = elements.contextMenu.getBoundingClientRect();
  const maxX = Math.max(margin, window.innerWidth - rect.width - margin);
  const maxY = Math.max(margin, window.innerHeight - rect.height - margin);
  const x = Math.min(Math.max(margin, contextMenuState.preferredPoint.x), maxX);
  const y = Math.min(Math.max(margin, contextMenuState.preferredPoint.y), maxY);
  elements.contextMenu.style.left = `${x}px`;
  elements.contextMenu.style.top = `${y}px`;
}

function closeProjectContextMenu({ restoreFocus = false } = {}) {
  const returnFocus = contextMenuState?.returnFocus;
  elements.contextMenu.hidden = true;
  contextMenuState = null;
  if (restoreFocus) requestAnimationFrame(() => returnFocus?.isConnected && returnFocus.focus());
}

function openProjectContextMenu(row, point, { focusFirst = false } = {}) {
  const attachment = attachmentFromRow(row);
  contextMenuState = {
    attachment,
    preferredPoint: { x: point.x, y: point.y },
    returnFocus: row
  };
  elements.contextTargetName.textContent = attachment.displayNameSnapshot;
  elements.contextTargetPath.textContent = attachment.pathSnapshot;
  elements.contextTargetPath.title = attachment.pathSnapshot;
  $('.context-menu-target .source-icon use', elements.contextMenu)
    .setAttribute('href', attachment.targetType === 'directory' ? '#i-folder' : '#i-file');
  elements.contextMenu.hidden = false;
  elements.contextMenu.style.left = `${point.x}px`;
  elements.contextMenu.style.top = `${point.y}px`;
  requestAnimationFrame(() => {
    positionContextMenu();
    if (focusFirst) elements.contextAddTodo.focus({ preventScroll: true });
  });
}

function positionQuickAdd() {
  if (elements.quickAdd.hidden) return;
  const margin = 12;
  const rect = elements.quickAdd.getBoundingClientRect();
  const preferredX = quickAddPoint?.x ?? ((window.innerWidth - rect.width) / 2);
  const preferredY = quickAddPoint?.y ?? ((window.innerHeight - rect.height) / 2);
  const maxX = Math.max(margin, window.innerWidth - rect.width - margin);
  const maxY = Math.max(76, window.innerHeight - rect.height - margin);
  elements.quickAdd.style.left = `${Math.min(Math.max(margin, preferredX), maxX)}px`;
  elements.quickAdd.style.top = `${Math.min(Math.max(76, preferredY), maxY)}px`;
}

function renderQuickAdd({ focus = false } = {}) {
  const quickAdd = state.quickAdd;
  elements.quickAdd.hidden = !quickAdd.open;
  if (!quickAdd.open) return;

  elements.entryLabel.textContent = entryLabel(quickAdd.trigger);
  elements.title.value = quickAdd.draft.title;
  elements.reminderCustom.value = toLocalInputValue(quickAdd.draft.reminderAt);
  elements.quickProjectName.textContent = projectName(quickAdd.projectId);

  elements.notice.hidden = !quickAdd.notice;
  elements.notice.textContent = quickAdd.notice ?? '';

  const attachment = quickAdd.draft.attachment;
  elements.sourceCard.hidden = !attachment;
  elements.sourceName.textContent = attachment?.displayNameSnapshot ?? '';
  elements.sourcePath.textContent = attachment?.pathSnapshot ?? '';
  elements.sourcePath.title = attachment?.pathSnapshot ?? '';
  $('.source-icon use', elements.sourceCard).setAttribute('href', attachment?.targetType === 'directory' ? '#i-folder' : '#i-file');

  $$('.reminder-chips .chip').forEach((button) => {
    const active = button.dataset.reminder === quickAdd.draft.reminderPreset;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  elements.customTime.hidden = quickAdd.draft.reminderPreset !== 'custom';

  const contextError = quickAdd.errors.project ?? quickAdd.errors.attachment ?? null;
  const hasSaveError = Boolean(quickAdd.errors.general);
  const hasVisibleError = hasSaveError || Boolean(contextError);
  elements.generalError.hidden = !hasVisibleError;
  $('strong', elements.generalError).textContent = hasSaveError
    ? '保存失败，内容已保留'
    : '暂时无法添加待办';
  $('span', elements.generalError).textContent = hasSaveError
    ? '请重试，或先复制待办内容。'
    : contextError ?? '';
  elements.errorActions.hidden = !hasSaveError;
  updateFormStatus();
  requestAnimationFrame(() => {
    positionQuickAdd();
    if (focus) elements.title.focus({ preventScroll: true });
  });
}

function render(options = {}) {
  renderProjectContext();
  renderMode();
  renderTasks();
  renderQuickAdd(options);
}

function attachmentFromRow(row) {
  return {
    targetType: row.dataset.targetType,
    targetId: row.dataset.targetId,
    displayNameSnapshot: row.dataset.displayNameSnapshot,
    pathSnapshot: row.dataset.pathSnapshot
  };
}

function openQuickAddSurface(trigger, point = null, returnFocus = null) {
  if (!state.quickAdd.open) quickAddReturnFocus = returnFocus;
  state = openQuickAdd(state, trigger);
  quickAddPoint = point ? { x: point.x + 12, y: point.y + 12 } : null;
  render({ focus: true });
}

function closeQuickAddSurface() {
  state = closeQuickAdd(state);
  failNextSave = false;
  render();
  const focusTarget = quickAddReturnFocus;
  quickAddReturnFocus = null;
  requestAnimationFrame(() => focusTarget?.isConnected && focusTarget.focus());
}

function setNormalPanel(view, { focusBell = false } = {}) {
  if (view === 'information' && elements.todoPanel.contains(document.activeElement)) {
    elements.normalTodoBell.focus();
  }
  rightPanelView = view;
  renderMode();
  renderCountsAndFilters();
  if (focusBell) requestAnimationFrame(() => elements.normalTodoBell.focus());
}

function returnToSimpleDocuments() {
  if (elements.simpleTodos.contains(document.activeElement)) elements.simpleTodoBell.focus();
  state = setSimpleView(state, 'documents');
  renderMode();
  renderCountsAndFilters();
  requestAnimationFrame(() => elements.simpleTodoBell.focus());
}

function reminderPatch(preset) {
  const now = new Date();
  if (preset === 'none') return { reminderPreset: preset, reminderAt: null };
  if (preset === '15m') return { reminderPreset: preset, reminderAt: new Date(now.getTime() + 15 * 60_000).toISOString() };
  if (preset === '1h') return { reminderPreset: preset, reminderAt: new Date(now.getTime() + 60 * 60_000).toISOString() };
  if (preset === 'today18') {
    const today = new Date(now);
    today.setHours(18, 0, 0, 0);
    return { reminderPreset: preset, reminderAt: today.toISOString() };
  }
  if (preset === 'tomorrow9') {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    return { reminderPreset: preset, reminderAt: tomorrow.toISOString() };
  }
  return { reminderPreset: 'custom', reminderAt: state.quickAdd.draft.reminderAt };
}

function doSubmit(simulateFailure = failNextSave) {
  if (saveLocked) return;
  saveLocked = true;
  updateFormStatus();
  const beforeCount = state.tasks.length;
  const frozenProjectId = state.quickAdd.projectId;
  const visibleProjectId = state.currentProjectId;
  state = submitDraft(state, new Date(), { simulateFailure });
  failNextSave = false;
  saveLocked = false;

  if (state.tasks.length === beforeCount + 1) {
    const savedToVisibleProject = frozenProjectId === visibleProjectId;
    if (savedToVisibleProject) {
      if (state.layoutMode === 'simple') state = setSimpleView(state, 'todos');
      else rightPanelView = 'todos';
    } else if (state.layoutMode === 'simple') {
      state = setSimpleView(state, 'documents');
    }
    render();
    showToast(savedToVisibleProject
      ? `待办已添加到“${projectName(frozenProjectId)}”`
      : `已添加到“${projectName(frozenProjectId)}”；当前仍显示“${projectName(visibleProjectId)}”`);
  } else {
    render();
    const blockingError = state.quickAdd.errors.general
      ?? state.quickAdd.errors.project
      ?? state.quickAdd.errors.attachment;
    if (blockingError) {
      showToast(blockingError, 'error');
      elements.title.focus();
    }
  }
}

function handleAction(button) {
  const action = button.dataset.action;
  const taskId = button.dataset.taskId;
  if (action === 'new-todo') openQuickAddSurface({ type: 'app' }, null, button);
  if (action === 'show-information') setNormalPanel('information', { focusBell: true });
  if (action === 'close-quick-add') closeQuickAddSurface();
  if (action === 'remove-attachment') {
    state = updateDraft(state, { attachment: null });
    renderQuickAdd();
  }
  if (action === 'copy-draft') {
    navigator.clipboard?.writeText(state.quickAdd.draft.title)
      .then(() => showToast('待办内容已复制'))
      .catch(() => showToast('复制失败，请手动选择内容', 'error'));
  }
  if (action === 'retry-save') doSubmit(false);
  if (action === 'select-task' && taskId) {
    state = { ...state, selectedTaskId: taskId };
    render();
  }
  if (action === 'complete-task' && taskId) {
    state = completeTask(state, taskId);
    render();
    showToast('待办已完成');
  }
  if (action === 'snooze-task' && taskId) {
    const minutes = Number(button.dataset.minutes);
    state = snoozeTask(state, taskId, new Date(Date.now() + minutes * 60_000).toISOString());
    render();
    showToast(`已推迟 ${minutes} 分钟提醒`);
  }
  if (action === 'integration-info') showToast('系统右键、全局快捷键和通知均为原型模拟');
}

document.addEventListener('click', (event) => {
  const clickedInsideContextMenu = elements.contextMenu.contains(event.target);
  if (contextMenuState && !clickedInsideContextMenu) closeProjectContextMenu();

  const button = event.target.closest('button');
  if (!button) return;

  if (button.dataset.testid === 'context-add-todo') {
    const menuState = contextMenuState;
    if (!menuState) return;
    closeProjectContextMenu();
    openQuickAddSurface(
      { type: 'project-entity', attachment: menuState.attachment },
      menuState.preferredPoint,
      menuState.returnFocus
    );
    return;
  }

  if (button.dataset.contextDemo) {
    const actionLabel = button.dataset.contextDemo;
    closeProjectContextMenu({ restoreFocus: true });
    showToast(`“${actionLabel}”沿用现有项目操作，本原型重点验证“添加待办”`);
    return;
  }

  if (button.dataset.action) {
    handleAction(button);
    return;
  }
  if (button.dataset.testid === 'mode-default') {
    state = setLayoutMode(state, 'default');
    render();
    return;
  }
  if (button.dataset.testid === 'mode-simple') {
    state = setSimpleView(setLayoutMode(state, 'simple'), 'documents');
    render();
    return;
  }
  if (button.dataset.testid === 'normal-todo-bell') {
    setNormalPanel(rightPanelView === 'todos' ? 'information' : 'todos');
    return;
  }
  if (button.dataset.testid === 'simple-todo-bell') {
    if (state.simpleView === 'todos') returnToSimpleDocuments();
    else {
      state = setSimpleView(state, 'todos');
      renderMode();
      renderCountsAndFilters();
      requestAnimationFrame(() => elements.returnToDocuments.focus());
    }
    return;
  }
  if (button.dataset.testid === 'return-to-documents') {
    returnToSimpleDocuments();
    return;
  }
  if (button.dataset.testid === 'filter-open' || button.dataset.filter === 'open') {
    state = { ...state, filter: 'open' };
    renderTasks();
    return;
  }
  if (button.dataset.testid === 'filter-completed' || button.dataset.filter === 'completed') {
    state = { ...state, filter: 'completed' };
    renderTasks();
    return;
  }
  if (button.dataset.testid === 'scenario-project-switch') {
    closeProjectContextMenu();
    const nextProjectId = state.currentProjectId === 'nx-8500' ? 'platform' : 'nx-8500';
    state = setCurrentProject(state, nextProjectId);
    state = { ...state, selectedTaskId: projectTasks(state)[0]?.id ?? null };
    render();
    showToast(state.quickAdd.open
      ? `已切换到“${currentProject().name}”；正在编辑的待办仍归属原项目`
      : `已切换到“${currentProject().name}”`);
    return;
  }
  if (button.dataset.testid === 'scenario-global') {
    openQuickAddSurface({ type: 'global' }, null, button);
    return;
  }
  if (button.dataset.testid === 'scenario-shell') {
    const activeMode = state.layoutMode === 'simple' ? elements.simpleMode : elements.defaultMode;
    const entityRow = $('[data-entity-key="primary-document"]', activeMode);
    const rect = entityRow.getBoundingClientRect();
    openProjectContextMenu(entityRow, { x: rect.right - 12, y: rect.top + rect.height / 2 });
    return;
  }
  if (button.dataset.testid === 'scenario-repeat') {
    if (!state.quickAdd.draft.title.trim()) {
      state = openQuickAdd(state, { type: 'global' });
      state = updateDraft(state, { title: '核对评审反馈中的待确认项' });
    }
    state = openQuickAdd(state, { type: 'project-entity', attachment: currentEntities()['primary-document'] });
    quickAddPoint = null;
    render({ focus: true });
    return;
  }
  if (button.dataset.testid === 'scenario-failure') {
    openQuickAddSurface({ type: 'global' }, null, button);
    if (!state.quickAdd.draft.title.trim()) state = updateDraft(state, { title: '确认评审结论并同步项目成员' });
    state = { ...state, quickAdd: { ...state.quickAdd, notice: '下一次提交将模拟写入失败，内容不会丢失' } };
    failNextSave = true;
    renderQuickAdd({ focus: true });
    return;
  }
  if (button.dataset.testid === 'scenario-reminder') {
    elements.notification.hidden = false;
    showToast('已模拟一条 Windows 到期提醒');
    return;
  }
  if (button.dataset.reminder) {
    state = updateDraft(state, reminderPatch(button.dataset.reminder));
    renderQuickAdd({ focus: button.dataset.reminder !== 'custom' });
    if (button.dataset.reminder === 'custom') requestAnimationFrame(() => elements.reminderCustom.focus());
  }
});

elements.form.addEventListener('submit', (event) => {
  event.preventDefault();
  doSubmit();
});

elements.title.addEventListener('input', () => {
  state = updateDraft(state, { title: elements.title.value });
  updateFormStatus();
});

elements.reminderCustom.addEventListener('input', () => {
  const value = elements.reminderCustom.value;
  const reminderAt = value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toISOString() : null;
  state = updateDraft(state, { reminderPreset: 'custom', reminderAt });
  updateFormStatus();
});

elements.notification.addEventListener('click', () => {
  elements.notification.hidden = true;
  const task = state.tasks.find((candidate) => candidate.id === 'seed-today');
  state = setCurrentProject(state, task.projectId);
  state = { ...state, selectedTaskId: task.id, filter: 'open' };
  if (state.layoutMode === 'simple') state = setSimpleView(state, 'todos');
  else rightPanelView = 'todos';
  render();
  requestAnimationFrame(() => document.querySelector('[data-task-id="seed-today"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  showToast(`已切换到“${projectName(task.projectId)}”并定位待办`);
});

document.addEventListener('keydown', (event) => {
  const entityRow = event.target.closest?.('[data-project-entity]');
  if (entityRow && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
    event.preventDefault();
    const rect = entityRow.getBoundingClientRect();
    openProjectContextMenu(
      entityRow,
      { x: rect.left + 24, y: rect.top + rect.height / 2 },
      { focusFirst: true }
    );
    return;
  }

  if (event.key === 'Escape') {
    if (contextMenuState) {
      event.preventDefault();
      closeProjectContextMenu({ restoreFocus: true });
    } else if (state.quickAdd.open) {
      event.preventDefault();
      closeQuickAddSurface();
    } else if (state.layoutMode === 'simple' && state.simpleView === 'todos') {
      event.preventDefault();
      returnToSimpleDocuments();
    } else if (state.layoutMode === 'default' && rightPanelView === 'todos') {
      event.preventDefault();
      setNormalPanel('information', { focusBell: true });
    }
    return;
  }

  if (event.key === 'Enter' && event.ctrlKey && state.quickAdd.open) {
    event.preventDefault();
    doSubmit();
  }
});

document.addEventListener('contextmenu', (event) => {
  if (elements.quickAdd.contains(event.target)) return;

  if (event.altKey) {
    event.preventDefault();
    closeProjectContextMenu();
    openQuickAddSurface({ type: 'global' }, { x: event.clientX, y: event.clientY });
    return;
  }

  const entityRow = event.target.closest('[data-project-entity]');
  if (entityRow) {
    event.preventDefault();
    openProjectContextMenu(entityRow, { x: event.clientX, y: event.clientY });
    return;
  }

  if (contextMenuState && !elements.contextMenu.contains(event.target)) closeProjectContextMenu();
});

window.addEventListener('resize', () => {
  positionContextMenu();
  positionQuickAdd();
});
render();
