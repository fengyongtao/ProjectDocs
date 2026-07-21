export const PROVIDER_PRESETS = Object.freeze({
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
  kimi: { label: 'Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k2' },
  custom: { label: '自定义', baseUrl: '', model: '' }
});

export const ONLINE_SOURCE_LIMIT = 5;

const FIXED_TIME = '2026-07-21T10:00:00.000Z';

export function createInitialState() {
  const project = createDemoProject();
  return {
    layoutMode: 'normal',
    activeSurface: 'agent',
    project,
    selectedDirectoryId: 'requirements',
    selectedDocumentId: 'prd',
    contextSelections: [],
    sessions: {},
    draftQuestion: '',
    provider: {
      type: 'deepseek',
      ...PROVIDER_PRESETS.deepseek,
      apiKeyConfigured: true,
      connectionStatus: 'idle'
    },
    settingsOpen: false,
    authorizationRequest: null,
    domainPermissions: allowAllDomains(project.documents),
    scenario: 'online-success',
    isGenerating: false,
    lastNotice: null
  };
}

export function createDemoProject() {
  return {
    id: 'projectdocs',
    name: 'ProjectDocs 智能问答原型',
    directories: [
      { id: 'requirements', parentId: null, name: '需求阶段', path: '需求阶段' },
      { id: 'research', parentId: 'requirements', name: '调研资料', path: '需求阶段/调研资料' },
      { id: 'development', parentId: null, name: '开发阶段', path: '开发阶段' },
      { id: 'testing', parentId: null, name: '测试阶段', path: '测试阶段' }
    ],
    documents: [
      createDocument('prd', '产品需求文档.md', 'requirements', '需求阶段/产品需求文档.md', 'local', ['智能问答', '范围'], '项目内容问答需要支持项目、目录和文件三个范围。'),
      createDocument('research-pdf', '用户调研报告.pdf', 'research', '需求阶段/调研资料/用户调研报告.pdf', 'local', ['调研'], '', 'metadata-only'),
      createDocument('api', 'API_Design.md', 'development', '开发阶段/API_Design.md', 'local', ['API', 'Electron'], '主进程负责内容读取与模型 API 调用。'),
      createDocument('test-plan', '智能问答测试计划.md', 'testing', '测试阶段/智能问答测试计划.md', 'local', ['测试'], '覆盖登录失效、超时和来源状态。'),
      createOnlineDocument('public-guide', '公开产品指南', 'requirements', '需求阶段/公开产品指南.url', 'https://docs.example.com/guide', 'docs.example.com', 'included'),
      createOnlineDocument('tencent-plan', '腾讯文档：迭代规划', 'development', '开发阶段/腾讯文档-迭代规划.url', 'https://docs.qq.com/doc/iteration', 'docs.qq.com', 'included'),
      createOnlineDocument('login-spec', '内部接口规范', 'development', '开发阶段/内部接口规范.url', 'https://wiki.example.com/api', 'wiki.example.com', 'login-required'),
      createOnlineDocument('timeout-board', '在线测试看板', 'testing', '测试阶段/在线测试看板.url', 'https://board.example.com/test', 'board.example.com', 'timeout'),
      createOnlineDocument('canvas-map', 'Canvas 架构图', 'development', '开发阶段/Canvas架构图.url', 'https://canvas.example.com/architecture', 'canvas.example.com', 'unsupported'),
      createOnlineDocument('extra-notes', '在线评审纪要', 'requirements', '需求阶段/在线评审纪要.url', 'https://meeting.example.com/review', 'meeting.example.com', 'included')
    ]
  };
}

export function selectDirectory(state, directoryId) {
  if (!state.project.directories.some((directory) => directory.id === directoryId)) {
    return state;
  }
  return {
    ...state,
    selectedDirectoryId: directoryId,
    selectedDocumentId: null
  };
}

export function selectDocument(state, documentId) {
  const document = state.project.documents.find((candidate) => candidate.id === documentId);
  if (!document) {
    return state;
  }
  return {
    ...state,
    selectedDirectoryId: document.directoryId,
    selectedDocumentId: documentId
  };
}

export function addContextSelection(state, kind, id) {
  if (!isValidContextSelection(state, kind, id)) {
    return state;
  }
  const selection = { kind, id };
  const alreadySelected = state.contextSelections.some((candidate) => candidate.kind === kind && candidate.id === id);
  if (alreadySelected) {
    return { ...state, lastNotice: '该目录或文件已在上下文中' };
  }
  const nextSelections = canonicalizeSelections([...state.contextSelections, selection]);
  return {
    ...state,
    contextSelections: nextSelections,
    draftQuestion: '',
    lastNotice: kind === 'directory' ? '目录及其子目录已添加到上下文' : '文件已添加到上下文'
  };
}

export function removeContextSelection(state, kind, id) {
  const contextSelections = state.contextSelections.filter((selection) => selection.kind !== kind || selection.id !== id);
  if (contextSelections.length === state.contextSelections.length) {
    return state;
  }
  return { ...state, contextSelections, draftQuestion: '', lastNotice: contextSelections.length === 0 ? '已恢复整个项目作为上下文' : '已从上下文移除' };
}

export function clearContextSelections(state) {
  if (state.contextSelections.length === 0) {
    return state;
  }
  return { ...state, contextSelections: [], draftQuestion: '', lastNotice: '已恢复整个项目作为上下文' };
}

export function getContextKey(state) {
  if (state.contextSelections.length === 0) {
    return `${state.project.id}:context:project`;
  }
  const targets = canonicalizeSelections(state.contextSelections)
    .map((selection) => `${selection.kind}:${selection.id}`)
    .join('|');
  return `${state.project.id}:context:${targets}`;
}

export function getContextDocuments(state) {
  if (state.contextSelections.length === 0) {
    return [...state.project.documents];
  }
  const documentIds = new Set();
  for (const selection of state.contextSelections) {
    if (selection.kind === 'document') {
      documentIds.add(selection.id);
      continue;
    }
    const directoryIds = collectDirectoryIds(state.project.directories, selection.id);
    for (const document of state.project.documents) {
      if (directoryIds.has(document.directoryId)) {
        documentIds.add(document.id);
      }
    }
  }
  return state.project.documents.filter((document) => documentIds.has(document.id));
}

export function getContextSummary(state) {
  const documents = getContextDocuments(state);
  const online = documents.filter((document) => document.sourceType === 'online');
  const readableLocal = documents.filter((document) => document.sourceType !== 'online' && document.readStatus === 'included');
  const included = documents.filter((document) => document.readStatus === 'included').length;
  return {
    registered: documents.length,
    readableLocal: readableLocal.length,
    online: online.length,
    included,
    degraded: documents.length - included
  };
}

export function rankSources(documents, question) {
  const terms = question.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((term) => term.length > 1);
  return [...documents]
    .map((document, index) => ({
      document,
      score: terms.reduce((total, term) => total + searchableText(document).includes(term) * 10, 0) - index / 100
    }))
    .sort((left, right) => right.score - left.score)
    .map(({ document }) => document);
}

export function selectSourcesForQuestion(state, question) {
  const ranked = rankSources(getContextDocuments(state), question);
  let onlineCount = 0;
  const included = [];
  const omitted = [];
  for (const document of ranked) {
    if (document.sourceType === 'online') {
      if (onlineCount >= ONLINE_SOURCE_LIMIT) {
        omitted.push(document);
        continue;
      }
      onlineCount += 1;
    }
    included.push(applyScenarioStatus(document, state.scenario, state.domainPermissions));
  }
  return { included, omitted };
}

export function submitQuestion(state, question = state.draftQuestion) {
  const normalizedQuestion = question.trim();
  if (!normalizedQuestion || state.isGenerating) {
    return state;
  }

  const selection = selectSourcesForQuestion(state, normalizedQuestion);
  const unauthorized = selection.included.find(
    (source) => source.sourceType === 'online' && state.domainPermissions[source.domain] === undefined
  );
  if (unauthorized) {
    return {
      ...state,
      draftQuestion: normalizedQuestion,
      authorizationRequest: { domain: unauthorized.domain, question: normalizedQuestion }
    };
  }

  return completeQuestion(state, normalizedQuestion, selection);
}

export function resolveAuthorization(state, allowed) {
  const request = state.authorizationRequest;
  if (!request) {
    return state;
  }
  const nextState = {
    ...state,
    authorizationRequest: null,
    domainPermissions: {
      ...state.domainPermissions,
      ...Object.fromEntries(
        getContextDocuments(state)
          .filter((document) => document.domain)
          .map((document) => [document.domain, allowed])
      )
    }
  };
  return completeQuestion(nextState, request.question, selectSourcesForQuestion(nextState, request.question));
}

export function clearCurrentSession(state) {
  const key = getContextKey(state);
  const sessions = { ...state.sessions };
  delete sessions[key];
  return { ...state, sessions, lastNotice: '已清空当前上下文会话' };
}

export function setProvider(state, type) {
  const preset = PROVIDER_PRESETS[type];
  if (!preset) {
    return state;
  }
  return {
    ...state,
    provider: {
      type,
      ...preset,
      apiKeyConfigured: state.provider.apiKeyConfigured,
      connectionStatus: 'idle'
    }
  };
}

export function updateProvider(state, patch) {
  return { ...state, provider: { ...state.provider, ...patch, connectionStatus: 'idle' } };
}

export function testProviderConnection(state, result = 'success') {
  return { ...state, provider: { ...state.provider, connectionStatus: result } };
}

export function applyScenario(state, scenario) {
  const next = {
    ...state,
    scenario,
    authorizationRequest: null,
    lastNotice: null,
    domainPermissions: scenario === 'authorization-refused' ? {} : allowAllDomains(state.project.documents)
  };
  if (scenario === 'authorization-refused') {
    next.domainPermissions = {};
  }
  return next;
}

export function currentSession(state) {
  return state.sessions[getContextKey(state)] ?? { messages: [], sources: [], omittedDocumentCount: 0, truncated: false, error: null };
}

function completeQuestion(state, question, selection) {
  const key = getContextKey(state);
  const current = currentSession(state);
  const refusedSources = selection.included.map((source) => {
    if (source.sourceType === 'online' && state.domainPermissions[source.domain] === false) {
      return { ...source, readStatus: 'metadata-only', contentIncluded: false, reason: '用户拒绝读取该域名正文' };
    }
    return source;
  });
  const error = state.scenario === 'model-failure' ? '模型 API 请求失败，问题和来源已保留，可重新生成。' : null;
  const messages = [
    ...current.messages,
    { role: 'user', content: question, createdAt: FIXED_TIME }
  ];
  if (!error) {
    messages.push({
      role: 'assistant',
      content: createAnswer(state.contextSelections.length === 0, refusedSources),
      createdAt: FIXED_TIME
    });
  }
  const session = {
    messages,
    sources: refusedSources,
    omittedDocumentCount: selection.omitted.length,
    truncated: state.scenario === 'context-truncated' || selection.omitted.length > 0,
    error
  };
  return {
    ...state,
    sessions: { ...state.sessions, [key]: session },
    draftQuestion: '',
    isGenerating: false,
    lastNotice: error ? null : '回答已生成'
  };
}

function createAnswer(isWholeProject, sources) {
  const included = sources.filter((source) => source.contentIncluded);
  const degraded = sources.filter((source) => !source.contentIncluded);
  const contextLabel = isWholeProject ? '整个项目' : '已添加上下文';
  return `${contextLabel}的资料表明，智能问答采用“上下文解析 → 内容筛选 → 来源验证 → 回答”的处理链。` +
    `本次读取了 ${included.length} 个正文来源` +
    (degraded.length > 0 ? `，另有 ${degraded.length} 个来源因登录、格式或超时仅使用元数据。` : '。') +
    '回答会保留实际来源，证据不足时不会根据未读取内容推断。';
}

function applyScenarioStatus(document, scenario, permissions) {
  if (document.sourceType !== 'online') {
    return document;
  }
  if (permissions[document.domain] === false) {
    return { ...document, readStatus: 'metadata-only', contentIncluded: false, reason: '用户拒绝在线正文读取' };
  }
  if (scenario === 'login-required' && document.id === 'login-spec') {
    return { ...document, readStatus: 'login-required', contentIncluded: false, reason: '登录会话已失效' };
  }
  if (scenario === 'timeout' && document.id === 'timeout-board') {
    return { ...document, readStatus: 'timeout', contentIncluded: false, reason: '页面加载超过 15 秒' };
  }
  if (scenario === 'online-success' && document.id === 'tencent-plan') {
    return { ...document, readStatus: 'included', contentIncluded: true, reason: undefined };
  }
  return document;
}

function collectDirectoryIds(directories, rootId) {
  const result = new Set(rootId ? [rootId] : []);
  const pending = rootId ? [rootId] : [];
  while (pending.length > 0) {
    const parentId = pending.shift();
    for (const directory of directories) {
      if (directory.parentId === parentId && !result.has(directory.id)) {
        result.add(directory.id);
        pending.push(directory.id);
      }
    }
  }
  return result;
}

function isValidContextSelection(state, kind, id) {
  if (kind === 'directory') {
    return state.project.directories.some((directory) => directory.id === id);
  }
  if (kind === 'document') {
    return state.project.documents.some((document) => document.id === id);
  }
  return false;
}

function canonicalizeSelections(selections) {
  return [...selections].sort((left, right) => `${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`));
}

function searchableText(document) {
  return [document.title, document.path, document.url, document.note, ...(document.tags ?? [])]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
}

function createDocument(id, title, directoryId, path, sourceType, tags, note, readStatus = 'included') {
  return {
    id,
    title,
    directoryId,
    path,
    sourceType,
    tags,
    note,
    readStatus,
    contentIncluded: readStatus === 'included'
  };
}

function createOnlineDocument(id, title, directoryId, path, url, domain, readStatus) {
  return {
    ...createDocument(id, title, directoryId, path, 'online', ['在线文档'], '', readStatus),
    url,
    domain
  };
}

function allowAllDomains(documents) {
  return Object.fromEntries(
    documents.filter((document) => document.domain).map((document) => [document.domain, true])
  );
}
