import {
  PROVIDER_PRESETS,
  addContextSelection,
  applyScenario,
  clearContextSelections,
  clearCurrentSession,
  createInitialState,
  currentSession,
  getContextDocuments,
  getContextSummary,
  removeContextSelection,
  resolveAuthorization,
  selectDirectory,
  selectDocument,
  setProvider,
  submitQuestion,
  testProviderConnection,
  updateProvider
} from './prototype-core.js';

let state = createInitialState();
const root = document.querySelector('#prototype-root');
const dialogRoot = document.querySelector('#dialog-root');
const toastRoot = document.querySelector('#toast-root');
const contextMenuRoot = document.querySelector('#context-menu-root');
let contextMenu = null;

document.querySelectorAll('[data-scenario]').forEach((button) => {
  button.addEventListener('click', () => {
    state = applyScenario(state, button.dataset.scenario);
    render();
  });
});

document.querySelector('[data-testid="toggle-layout"]').addEventListener('click', () => {
  state = { ...state, layoutMode: state.layoutMode === 'normal' ? 'simple' : 'normal', activeSurface: 'agent' };
  render();
});

function render() {
  document.querySelectorAll('[data-scenario]').forEach((button) => {
    button.classList.toggle('active', button.dataset.scenario === state.scenario);
  });
  document.querySelector('[data-testid="toggle-layout"]').textContent =
    state.layoutMode === 'normal' ? '切换简易模式' : '返回正常模式';
  root.innerHTML = state.layoutMode === 'normal' ? renderNormalFrame() : renderSimpleFrame();
  dialogRoot.innerHTML = renderDialog();
  contextMenuRoot.innerHTML = renderContextMenu();
  toastRoot.innerHTML = state.lastNotice ? `<div class="toast">${escapeHtml(state.lastNotice)}</div>` : '';
  bindProductEvents();
  bindDialogEvents();
  bindContextMenuEvents();
}

function renderNormalFrame() {
  const selectedDocument = state.project.documents.find((document) => document.id === state.selectedDocumentId);
  return `
    <section class="app-frame" data-testid="normal-mode-frame">
      <aside class="left-rail" aria-label="左侧面板">
        ${railButton('☷', '目录', true)}
        ${railButton('▣', '项目列表')}
        ${railButton('↗', '分享当前项目')}
        <span class="rail-spacer"></span>
        ${railButton('⚙', '设置', false, 'open-settings')}
      </aside>
      ${renderProjectSidebar()}
      <div class="resizer" aria-hidden="true"></div>
      <main class="content-panel">
        <div class="tabs">
          <button class="tab active">${escapeHtml(selectedDocument?.title ?? '产品需求文档.md')}　×</button>
          <button class="tab">API_Design.md　×</button>
        </div>
        <div class="content-header">
          <div>
            <div class="content-title">${escapeHtml(selectedDocument?.title ?? '产品需求文档.md')}</div>
            <div class="content-subtitle">${escapeHtml(selectedDocument?.path ?? '需求阶段/产品需求文档.md')}</div>
          </div>
          <input class="search" aria-label="搜索项目文档" placeholder="搜索项目文档..." />
        </div>
        <article class="document-preview">
          <h1>ProjectDocs 项目内容智能问答</h1>
          <p>本原型从当前 ProjectDocs 文档工作台直接扩展。当前文档仍保持选中和预览，右侧辅助区域用于显示智能问答。</p>
          <h2>上下文选择</h2>
          <ul>
            <li>未添加目录或文件时，默认检索当前项目全部已登记文档。</li>
            <li>在左侧目录树右键，可将目录或文件添加到上下文。</li>
            <li>目录自动包含全部子目录，多个条目的实际文档会去重。</li>
          </ul>
          <h2>在线文档</h2>
          <p>公开页面和已有登录会话中的在线文档可以作为来源；读取失败时保留 URL 与失败状态并降级为元数据。</p>
        </article>
      </main>
      ${state.activeSurface === 'agent' ? renderAgentPanel() : renderInfoPanel()}
      <aside class="right-rail" aria-label="右侧面板">
        ${railButton('✦', '智能问答', state.activeSurface === 'agent', 'show-agent')}
        ${railButton('▤', '文档详情')}
        ${railButton('◷', '信息栏', state.activeSurface === 'info', 'show-info')}
      </aside>
    </section>`;
}

function renderSimpleFrame() {
  return `
    <section class="simple-frame" data-testid="simple-mode-frame">
      <header class="simple-header">
        <strong>${escapeHtml(state.project.name)}</strong>
        <div class="simple-actions">
          ${railButton('▣', '项目列表')}
          ${railButton('✦', '智能问答', state.activeSurface === 'agent', 'show-agent')}
          ${railButton('⚙', '设置', false, 'open-settings')}
        </div>
      </header>
      <div class="simple-content">
        ${state.activeSurface === 'agent'
          ? `<div class="simple-agent">
              <div class="panel-header"><button class="simple-back" data-action="show-documents">← 返回文档</button><strong>智能问答</strong><span></span></div>
              ${renderAgentBody(true)}
            </div>`
          : `<div class="tree">${renderTreeItems()}</div>`}
      </div>
    </section>`;
}

function renderProjectSidebar() {
  return `
    <aside class="project-sidebar">
      <div class="panel-header"><div class="panel-heading"><div class="panel-title">${escapeHtml(state.project.name)}</div><div class="panel-subtitle">当前项目</div></div></div>
      <div class="tree" data-tree-area>${renderTreeItems()}<div class="tree-empty-area" data-tree-empty-area title="右键可恢复整个项目上下文"></div></div>
    </aside>`;
}

function renderTreeItems() {
  return state.project.directories.map((directory) => {
    const documents = state.project.documents.filter((document) => document.directoryId === directory.id);
    return `
      <div class="tree-stage">${escapeHtml(directory.path)}</div>
      <button class="tree-item ${state.selectedDirectoryId === directory.id && !state.selectedDocumentId ? 'selected' : ''} ${isContextSelected('directory', directory.id) ? 'in-context' : ''}" data-directory-id="${directory.id}" title="右键添加到上下文">
        <span class="icon">▾</span><span class="label">${escapeHtml(directory.name)}</span>${isContextSelected('directory', directory.id) ? '<span class="context-dot" aria-label="已在上下文中">●</span>' : ''}
      </button>
      ${documents.map((document) => `
        <button class="tree-item child ${state.selectedDocumentId === document.id ? 'selected' : ''} ${isContextSelected('document', document.id) ? 'in-context' : ''}" data-document-id="${document.id}" title="右键添加到上下文">
          <span class="icon">${document.sourceType === 'online' ? '◎' : '▤'}</span><span class="label">${escapeHtml(document.title)}</span>${isContextSelected('document', document.id) ? '<span class="context-dot" aria-label="已在上下文中">●</span>' : ''}
        </button>`).join('')}`;
  }).join('');
}

function renderInfoPanel() {
  return `
    <aside class="info-panel" data-testid="info-panel">
      <div class="panel-header"><div class="panel-title">信息栏</div></div>
      <div class="messages"><div class="empty-agent"><strong>最近打开</strong><span>产品需求文档.md</span><span>API_Design.md</span></div></div>
    </aside>`;
}

function renderAgentPanel() {
  return `<aside class="agent-panel" data-testid="agent-panel">
    <div class="panel-header">
      <div class="agent-title-wrap"><span class="agent-title-icon">✦</span><div class="panel-heading"><div class="panel-title">智能问答</div><div class="panel-subtitle">回答基于当前 ProjectDocs 内容</div></div></div>
      <button class="icon-button" data-action="show-info" aria-label="关闭智能问答">×</button>
    </div>
    ${renderAgentBody(false)}
  </aside>`;
}

function renderAgentBody(simple) {
  const summary = getContextSummary(state);
  const session = currentSession(state);
  return `
    <div class="context-section" data-testid="context-summary">
      <div class="context-header"><strong>上下文</strong>${state.contextSelections.length > 0 ? '<button class="text-button" data-action="use-whole-project">恢复整个项目</button>' : ''}</div>
      ${renderContextSelectionSummary()}
      <div class="metric-grid">
        ${metric(summary.registered, '文档')}${metric(summary.readableLocal, '文本')}${metric(summary.online, '在线')}${metric(summary.included, '可纳入')}${metric(summary.degraded, '降级')}
      </div>
    </div>
    <div class="messages" data-testid="agent-messages">
      ${session.messages.length === 0 ? `
        <div class="empty-agent"><strong>询问当前上下文</strong><span>可以总结内容、查找要求，或比较本地与在线资料。</span><button class="button" data-action="use-suggestion">总结当前上下文的核心内容</button></div>`
        : renderMessages(session)}
    </div>
    <div class="composer">
      <div class="privacy-note">🔒 当前上下文中的本地与在线内容将发送到 ${escapeHtml(state.provider.label)}；本原型不会真实发送。</div>
      <form class="composer-form" data-testid="question-form">
        <textarea data-testid="question-input" placeholder="输入关于当前上下文的问题…">${escapeHtml(state.draftQuestion)}</textarea>
        <div class="composer-actions">
          <span class="model-label">${escapeHtml(state.provider.label)} · ${escapeHtml(state.provider.model || '未设置模型')}</span>
          <div class="inline-actions">
            <button class="button" type="button" data-action="clear-session">清空</button>
            <button class="button primary" type="submit">发送</button>
          </div>
        </div>
      </form>
    </div>`;
}

function renderMessages(session) {
  return `${session.messages.map((message) => `
    <div class="message ${message.role}">
      <div class="message-label">${message.role === 'user' ? '你' : '项目助手'}</div>
      <div class="message-body">${escapeHtml(message.content)}</div>
    </div>`).join('')}
    ${session.error ? `<div class="error-card" role="alert">${escapeHtml(session.error)}<div class="inline-actions"><button class="button danger" data-action="retry-question">重新生成</button></div></div>` : ''}
    ${session.sources.length > 0 ? `
      <details class="source-box" open data-testid="source-list">
        <summary>本次来源（${session.sources.length}）</summary>
        <div class="source-list">${session.sources.map(renderSource).join('')}</div>
      </details>` : ''}
    ${session.truncated ? `<div class="truncated-note">部分内容已截断或省略 ${session.omittedDocumentCount} 个在线来源。</div>` : ''}`;
}

function renderSource(source) {
  return `<div class="source-row" data-source-status="${source.readStatus}">
    <div class="source-name"><strong>${source.sourceType === 'online' ? '◎' : '▤'} ${escapeHtml(source.title)}</strong><small>${escapeHtml(source.url ?? source.path)}</small></div>
    <span class="status ${source.readStatus}">${statusLabel(source.readStatus)}</span>
  </div>`;
}

function renderDialog() {
  if (state.authorizationRequest) {
    return `<div class="modal-backdrop" data-testid="authorization-dialog"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="authorization-title">
      <h2 id="authorization-title">允许读取在线文档</h2>
      <p>ProjectDocs 将复用当前已有登录会话，读取你在该站点本来就有权限访问的页面正文。本原型只演示授权流程，不会访问真实页面。</p>
      <div class="domain-card"><strong>${escapeHtml(state.authorizationRequest.domain)}</strong><span>正文将和本地项目内容一起发送到 ${escapeHtml(state.provider.label)}</span></div>
      <p>不会读取密码、Cookie、令牌、隐藏表单、跨域 iframe 或关联页面，也不会执行页面中的操作指令。</p>
      <div class="dialog-actions"><button class="button" data-action="deny-domain">暂不读取</button><button class="button primary" data-action="allow-domain">允许本次读取</button></div>
    </section></div>`;
  }
  if (state.settingsOpen) {
    return renderSettingsDialog();
  }
  return '';
}

function renderSettingsDialog() {
  const connectionText = {
    idle: '尚未测试连接', success: '连接成功：接口与模型可用', failure: '连接失败：模拟鉴权错误'
  }[state.provider.connectionStatus];
  return `<div class="modal-backdrop" data-testid="provider-settings-dialog"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <h2 id="settings-title">智能问答 API</h2>
    <p>供应商预设只填写建议地址，API地址和模型都可以修改。原型不会保存或发送密钥。</p>
    <div class="provider-tabs">${Object.entries(PROVIDER_PRESETS).map(([type, preset]) => `<button class="provider-tab ${state.provider.type === type ? 'active' : ''}" data-provider="${type}">${preset.label}</button>`).join('')}</div>
    <label class="form-field">API 地址<input data-provider-field="baseUrl" value="${escapeAttribute(state.provider.baseUrl)}" /></label>
    <label class="form-field">模型<input data-provider-field="model" value="${escapeAttribute(state.provider.model)}" /></label>
    <label class="form-field">API 密钥<input type="password" value="prototype-key" aria-label="API 密钥" /></label>
    <div class="connection-status ${state.provider.connectionStatus}">${connectionText}</div>
    <div class="dialog-actions"><button class="button" data-action="test-provider-failure">模拟失败</button><button class="button" data-action="test-provider">测试连接</button><button class="button primary" data-action="close-settings">完成</button></div>
  </section></div>`;
}

function renderContextSelectionSummary() {
  if (state.contextSelections.length === 0) {
    return `<div class="context-default"><div><span class="context-icon">▣</span><strong>整个项目</strong></div><span>未指定条目，将使用项目内全部文档。可在左侧目录树右键“添加到上下文”。</span></div>`;
  }
  return `<div class="context-chip-list" aria-label="已添加到上下文">
    ${state.contextSelections.map((selection) => {
      const item = getContextItem(selection);
      return `<span class="context-chip"><span>${selection.kind === 'directory' ? '▾' : '▤'}</span><span class="context-chip-label">${escapeHtml(item?.path ?? item?.title ?? selection.id)}</span><button type="button" data-remove-context-kind="${selection.kind}" data-remove-context-id="${selection.id}" aria-label="从上下文移除 ${escapeAttribute(item?.name ?? item?.title ?? selection.id)}">×</button></span>`;
    }).join('')}
    <span class="context-count">实际纳入 ${getContextDocuments(state).length} 个文档（已去重）</span>
  </div>`;
}

function renderContextMenu() {
  if (!contextMenu) return '';
  const style = `left:${contextMenu.x}px;top:${contextMenu.y}px`;
  if (contextMenu.kind === 'project') {
    return `<div class="tree-context-menu" role="menu" style="${style}"><button role="menuitem" data-context-action="use-project"><span>▣</span>使用整个项目作为上下文</button></div>`;
  }
  const selected = isContextSelected(contextMenu.kind, contextMenu.id);
  return `<div class="tree-context-menu" role="menu" style="${style}">
    <div class="context-menu-caption">${escapeHtml(contextMenu.label)}</div>
    <button role="menuitem" data-context-action="add" ${selected ? 'disabled' : ''}><span>✦</span>${selected ? '已添加到上下文' : '添加到上下文'}</button>
  </div>`;
}

function bindProductEvents() {
  root.querySelectorAll('[data-directory-id]').forEach((button) => button.addEventListener('click', () => {
    state = selectDirectory(state, button.dataset.directoryId);
    render();
  }));
  root.querySelectorAll('[data-directory-id]').forEach((button) => button.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openContextMenu(event, 'directory', button.dataset.directoryId, getContextItem({ kind: 'directory', id: button.dataset.directoryId })?.path);
  }));
  root.querySelectorAll('[data-document-id]').forEach((button) => button.addEventListener('click', () => {
    state = selectDocument(state, button.dataset.documentId);
    render();
  }));
  root.querySelectorAll('[data-document-id]').forEach((button) => button.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openContextMenu(event, 'document', button.dataset.documentId, getContextItem({ kind: 'document', id: button.dataset.documentId })?.path);
  }));
  root.querySelectorAll('[data-tree-empty-area]').forEach((area) => area.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    openContextMenu(event, 'project', state.project.id, state.project.name);
  }));
  root.querySelectorAll('[data-remove-context-kind]').forEach((button) => button.addEventListener('click', () => {
    state = removeContextSelection(state, button.dataset.removeContextKind, button.dataset.removeContextId);
    contextMenu = null;
    render();
  }));
  root.querySelectorAll('[data-action]').forEach(bindAction);
  const form = root.querySelector('[data-testid="question-form"]');
  const input = root.querySelector('[data-testid="question-input"]');
  if (input) {
    input.addEventListener('input', () => { state = { ...state, draftQuestion: input.value }; });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
  }
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    state = submitQuestion({ ...state, draftQuestion: input.value });
    render();
  });
}

function bindContextMenuEvents() {
  contextMenuRoot.querySelectorAll('[data-context-action]').forEach((button) => button.addEventListener('click', () => {
    if (button.dataset.contextAction === 'add') {
      state = addContextSelection(state, contextMenu.kind, contextMenu.id);
    }
    if (button.dataset.contextAction === 'use-project') {
      state = clearContextSelections(state);
    }
    contextMenu = null;
    render();
  }));
}

function bindDialogEvents() {
  dialogRoot.querySelectorAll('[data-action]').forEach(bindAction);
  dialogRoot.querySelectorAll('[data-provider]').forEach((button) => button.addEventListener('click', () => {
    state = setProvider(state, button.dataset.provider);
    render();
  }));
  dialogRoot.querySelectorAll('[data-provider-field]').forEach((input) => input.addEventListener('input', () => {
    state = updateProvider(state, { [input.dataset.providerField]: input.value });
  }));
}

function bindAction(element) {
  element.addEventListener('click', () => handleAction(element.dataset.action));
}

function handleAction(action) {
  if (action === 'show-agent') state = { ...state, activeSurface: 'agent' };
  if (action === 'show-info' || action === 'show-documents') state = { ...state, activeSurface: 'info' };
  if (action === 'open-settings') state = { ...state, settingsOpen: true };
  if (action === 'close-settings') state = { ...state, settingsOpen: false };
  if (action === 'allow-domain') state = resolveAuthorization(state, true);
  if (action === 'deny-domain') state = resolveAuthorization(state, false);
  if (action === 'clear-session') state = clearCurrentSession(state);
  if (action === 'use-whole-project') state = clearContextSelections(state);
  if (action === 'use-suggestion') state = { ...state, draftQuestion: '总结当前上下文的核心内容' };
  if (action === 'retry-question') state = submitQuestion({ ...state, scenario: 'online-success' }, '重新总结当前上下文，并列出证据来源');
  if (action === 'test-provider') state = testProviderConnection(state, 'success');
  if (action === 'test-provider-failure') state = testProviderConnection(state, 'failure');
  render();
}

function openContextMenu(event, kind, id, label) {
  contextMenu = { kind, id, label, x: Math.min(event.clientX, window.innerWidth - 250), y: Math.min(event.clientY, window.innerHeight - 110) };
  render();
}

function isContextSelected(kind, id) {
  return state.contextSelections.some((selection) => selection.kind === kind && selection.id === id);
}

function getContextItem(selection) {
  return selection.kind === 'directory'
    ? state.project.directories.find((directory) => directory.id === selection.id)
    : state.project.documents.find((document) => document.id === selection.id);
}

function statusLabel(status) {
  return {
    pending: '等待读取', loading: '正在加载', included: '正文已提取',
    'login-required': '需要重新登录', unsupported: '网站不允许读取',
    'metadata-only': '仅使用元数据', timeout: '加载超时', failed: '读取失败'
  }[status] ?? status;
}

function metric(value, label) { return `<div class="metric"><strong>${value}</strong><span>${label}</span></div>`; }
function railButton(icon, label, active = false, action = '') {
  return `<button class="rail-button ${active ? 'active' : ''}" title="${label}" aria-label="${label}" ${action ? `data-action="${action}"` : ''}><span class="icon">${icon}</span></button>`;
}
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]); }
function escapeAttribute(value) { return escapeHtml(value); }

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (contextMenu) contextMenu = null;
  else if (state.authorizationRequest) state = { ...state, authorizationRequest: null };
  else if (state.settingsOpen) state = { ...state, settingsOpen: false };
  else if (state.layoutMode === 'simple' && state.activeSurface === 'agent') state = { ...state, activeSurface: 'info' };
  else if (state.activeSurface === 'agent') state = { ...state, activeSurface: 'info' };
  render();
});

document.addEventListener('click', (event) => {
  if (!contextMenu || event.target.closest('.tree-context-menu')) return;
  contextMenu = null;
  render();
});

render();
