const PROJECTS = [
  { id: 'nx-8500', name: 'NX-8500 核心动力系统' },
  { id: 'platform', name: '钢结构一体化平台' }
];

const ATTACHMENT_TYPES = new Set(['document', 'directory']);

function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60_000).toISOString();
}

function addDaysAt(date, days, hours, minutes = 0) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  next.setHours(hours, minutes, 0, 0);
  return next.toISOString();
}

function isAbsolutePathLike(value) {
  return /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\') || value.startsWith('/');
}

function isValidAttachment(attachment) {
  return Boolean(
    attachment
    && ATTACHMENT_TYPES.has(attachment.targetType)
    && typeof attachment.targetId === 'string'
    && attachment.targetId.trim()
    && !isAbsolutePathLike(attachment.targetId)
    && typeof attachment.displayNameSnapshot === 'string'
    && attachment.displayNameSnapshot.trim()
    && typeof attachment.pathSnapshot === 'string'
    && attachment.pathSnapshot.trim()
  );
}

function copyAttachment(attachment) {
  if (!isValidAttachment(attachment)) {
    return null;
  }

  return {
    targetType: attachment.targetType,
    targetId: attachment.targetId,
    displayNameSnapshot: attachment.displayNameSnapshot,
    pathSnapshot: attachment.pathSnapshot
  };
}

function emptyDraft() {
  return {
    title: '',
    reminderPreset: 'none',
    reminderAt: null,
    attachment: null
  };
}

function seedTasks(now) {
  return [
    {
      id: 'seed-overdue',
      title: '审查系统架构图并反馈',
      status: 'open',
      reminderAt: addMinutes(now, -70),
      projectId: 'nx-8500',
      projectName: 'NX-8500 核心动力系统',
      attachment: {
        targetType: 'document',
        targetId: 'document-architecture',
        displayNameSnapshot: '系统架构图_v2.pdf',
        pathSnapshot: '设计规范/系统架构图_v2.pdf'
      },
      createdAt: addMinutes(now, -1_440),
      completedAt: null
    },
    {
      id: 'seed-today',
      title: '确认材料力学报告关键指标',
      status: 'open',
      reminderAt: addMinutes(now, 120),
      projectId: 'nx-8500',
      projectName: 'NX-8500 核心动力系统',
      attachment: null,
      createdAt: addMinutes(now, -180),
      completedAt: null
    },
    {
      id: 'seed-later',
      title: '准备 NX-8500 评审会议材料',
      status: 'open',
      reminderAt: addDaysAt(now, 1, 9),
      projectId: 'nx-8500',
      projectName: 'NX-8500 核心动力系统',
      attachment: null,
      createdAt: addMinutes(now, -90),
      completedAt: null
    },
    {
      id: 'seed-none',
      title: '更新项目团队名单',
      status: 'open',
      reminderAt: null,
      projectId: 'nx-8500',
      projectName: 'NX-8500 核心动力系统',
      attachment: null,
      createdAt: addMinutes(now, -60),
      completedAt: null
    },
    {
      id: 'seed-platform-today',
      title: '确认平台发布范围',
      status: 'open',
      reminderAt: addMinutes(now, 180),
      projectId: 'platform',
      projectName: '钢结构一体化平台',
      attachment: null,
      createdAt: addMinutes(now, -120),
      completedAt: null
    },
    {
      id: 'seed-platform-none',
      title: '整理平台需求清单',
      status: 'open',
      reminderAt: null,
      projectId: 'platform',
      projectName: '钢结构一体化平台',
      attachment: null,
      createdAt: addMinutes(now, -30),
      completedAt: null
    }
  ];
}

export function createInitialState(now = new Date()) {
  return {
    projects: PROJECTS.map((project) => ({ ...project })),
    currentProjectId: 'nx-8500',
    layoutMode: 'default',
    simpleView: 'documents',
    filter: 'open',
    selectedTaskId: 'seed-today',
    tasks: seedTasks(now),
    nextTodoId: 1,
    quickAdd: {
      open: false,
      trigger: { type: 'global' },
      projectId: null,
      draft: emptyDraft(),
      errors: {},
      notice: null,
      submitting: false
    },
    feedback: null,
    notification: null,
    metrics: {
      quickAddOpenCount: 0,
      submitCount: 0
    }
  };
}

export function setCurrentProject(state, projectId) {
  if (!state.projects.some((project) => project.id === projectId)) {
    return state;
  }

  if (state.currentProjectId === projectId) {
    return state;
  }

  return { ...state, currentProjectId: projectId };
}

export function projectTasks(state, projectId = state.currentProjectId) {
  return state.tasks.filter((task) => task.projectId === projectId);
}

export function setLayoutMode(state, layoutMode) {
  if (layoutMode !== 'default' && layoutMode !== 'simple') {
    return state;
  }

  return { ...state, layoutMode };
}

export function setSimpleView(state, simpleView) {
  if (simpleView !== 'documents' && simpleView !== 'todos') {
    return state;
  }

  return { ...state, simpleView };
}

export function openQuickAdd(state, trigger) {
  const hasDraft = Boolean(
    state.quickAdd.draft.title.trim()
    || state.quickAdd.draft.reminderAt
    || state.quickAdd.draft.attachment
  );

  if (hasDraft) {
    return {
      ...state,
      quickAdd: {
        ...state.quickAdd,
        open: true,
        notice: '已有待办正在编辑'
      },
      metrics: { ...state.metrics, quickAddOpenCount: 1 }
    };
  }

  const attachmentExpected = trigger.type === 'project-entity' || trigger.type === 'shell';
  const attachment = attachmentExpected
    ? copyAttachment(trigger.attachment)
    : null;
  const attachmentError = attachmentExpected && !attachment
    ? '附件不是有效的项目文件或文件夹，请重新选择。'
    : null;

  return {
    ...state,
    quickAdd: {
      ...state.quickAdd,
      open: true,
      trigger,
      projectId: state.currentProjectId,
      draft: { ...state.quickAdd.draft, attachment },
      errors: attachmentError ? { attachment: attachmentError } : {},
      notice: trigger.type === 'global' ? '不会读取当前应用内容' : null,
      submitting: false
    },
    feedback: null,
    metrics: { ...state.metrics, quickAddOpenCount: 1 }
  };
}

export function closeQuickAdd(state, { discard = false } = {}) {
  return {
    ...state,
    quickAdd: {
      ...state.quickAdd,
      open: false,
      projectId: discard ? null : state.quickAdd.projectId,
      draft: discard ? emptyDraft() : state.quickAdd.draft,
      errors: discard ? {} : state.quickAdd.errors,
      notice: null,
      submitting: false
    },
    metrics: { ...state.metrics, quickAddOpenCount: 0 }
  };
}

export function updateDraft(state, patch) {
  const errors = { ...state.quickAdd.errors };
  for (const key of Object.keys(patch)) {
    delete errors[key];
  }

  return {
    ...state,
    quickAdd: {
      ...state.quickAdd,
      draft: { ...state.quickAdd.draft, ...patch },
      errors,
      notice: state.quickAdd.notice === '已有待办正在编辑' ? state.quickAdd.notice : null
    },
    feedback: null
  };
}

export function validateDraft(draft, now = new Date()) {
  const errors = {};
  if (!draft.title?.trim()) {
    errors.title = '请输入待办内容';
  }

  if (draft.reminderAt) {
    const reminder = new Date(draft.reminderAt);
    if (Number.isNaN(reminder.getTime()) || reminder.getTime() <= now.getTime()) {
      errors.reminderAt = '提醒时间必须晚于当前时间';
    }
  }

  return errors;
}

export function submitDraft(state, now = new Date(), options = {}) {
  const errors = validateDraft(state.quickAdd.draft, now);
  const projectId = state.quickAdd.projectId;
  const project = state.projects.find((candidate) => candidate.id === projectId);

  if (!project) {
    errors.project = '所属项目已失效，请关闭后在有效项目中重新创建。';
  }

  if (state.quickAdd.errors.attachment || (
    state.quickAdd.draft.attachment
    && !isValidAttachment(state.quickAdd.draft.attachment)
  )) {
    errors.attachment = state.quickAdd.errors.attachment
      ?? '附件不是有效的项目文件或文件夹，请重新选择。';
  }

  if (Object.keys(errors).length > 0) {
    return {
      ...state,
      quickAdd: { ...state.quickAdd, open: true, errors, submitting: false },
      feedback: { kind: 'error', message: '请检查待办内容和提醒时间' }
    };
  }

  if (options.simulateFailure) {
    return {
      ...state,
      quickAdd: {
        ...state.quickAdd,
        open: true,
        errors: { general: '保存失败，内容已保留。请重试或复制内容。' },
        submitting: false
      },
      feedback: { kind: 'error', message: '保存失败，内容已保留' }
    };
  }

  const task = {
    id: `todo-${state.nextTodoId}`,
    title: state.quickAdd.draft.title.trim(),
    status: 'open',
    reminderAt: state.quickAdd.draft.reminderAt,
    projectId,
    projectName: project.name,
    attachment: copyAttachment(state.quickAdd.draft.attachment),
    createdAt: now.toISOString(),
    completedAt: null
  };

  return {
    ...state,
    tasks: [...state.tasks, task],
    nextTodoId: state.nextTodoId + 1,
    selectedTaskId: task.id,
    filter: 'open',
    simpleView: state.layoutMode === 'simple' ? 'todos' : state.simpleView,
    quickAdd: {
      ...state.quickAdd,
      open: false,
      projectId: null,
      draft: emptyDraft(),
      errors: {},
      notice: null,
      submitting: false
    },
    feedback: { kind: 'success', message: '待办已添加' },
    metrics: {
      ...state.metrics,
      quickAddOpenCount: 0,
      submitCount: state.metrics.submitCount + 1
    }
  };
}

export function completeTask(state, taskId, now = new Date()) {
  const target = state.tasks.find((task) => task.id === taskId);
  if (!target || target.projectId !== state.currentProjectId || target.status !== 'open') {
    return state;
  }

  return {
    ...state,
    tasks: state.tasks.map((task) => task.id === taskId
      ? { ...task, status: 'completed', completedAt: now.toISOString() }
      : task),
    selectedTaskId: taskId,
    feedback: { kind: 'success', message: '待办已完成' }
  };
}

export function snoozeTask(state, taskId, reminderAt, now = new Date()) {
  const target = state.tasks.find((task) => task.id === taskId);
  const reminder = new Date(reminderAt);
  if (
    !target
    || target.projectId !== state.currentProjectId
    || target.status !== 'open'
    || Number.isNaN(reminder.getTime())
    || reminder.getTime() <= now.getTime()
  ) {
    return state;
  }

  return {
    ...state,
    tasks: state.tasks.map((task) => task.id === taskId
      ? { ...task, status: 'open', reminderAt, completedAt: null }
      : task),
    selectedTaskId: taskId,
    filter: 'open',
    feedback: { kind: 'success', message: '提醒时间已更新' }
  };
}

function sameLocalDate(left, right) {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

export function groupOpenTasks(tasks, now = new Date()) {
  const groups = { overdue: [], today: [], later: [], none: [] };

  for (const task of tasks) {
    if (task.status !== 'open') {
      continue;
    }

    if (!task.reminderAt) {
      groups.none.push(task);
      continue;
    }

    const reminder = new Date(task.reminderAt);
    if (Number.isNaN(reminder.getTime())) {
      groups.none.push(task);
      continue;
    }

    if (reminder.getTime() < now.getTime()) {
      groups.overdue.push(task);
    } else if (sameLocalDate(reminder, now)) {
      groups.today.push(task);
    } else {
      groups.later.push(task);
    }
  }

  return groups;
}
