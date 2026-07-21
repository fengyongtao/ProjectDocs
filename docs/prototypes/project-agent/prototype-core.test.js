import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  ONLINE_SOURCE_LIMIT,
  PROVIDER_PRESETS,
  addContextSelection,
  applyScenario,
  clearContextSelections,
  clearCurrentSession,
  createInitialState,
  currentSession,
  getContextDocuments,
  getContextKey,
  getContextSummary,
  removeContextSelection,
  resolveAuthorization,
  selectDocument,
  selectDirectory,
  selectSourcesForQuestion,
  setProvider,
  submitQuestion
} from './prototype-core.js';

test('empty context selection uses every registered project document', () => {
  const state = createInitialState();
  const documents = getContextDocuments(state);
  assert.equal(documents.length, state.project.documents.length);
  assert.ok(documents.some((document) => document.sourceType === 'online'));
  assert.deepEqual(getContextSummary(state), {
    registered: 10,
    readableLocal: 3,
    online: 6,
    included: 6,
    degraded: 4
  });
});

test('adding a directory includes descendants and excludes sibling stages', () => {
  let state = createInitialState();
  state = addContextSelection(state, 'directory', 'requirements');
  const ids = getContextDocuments(state).map((document) => document.id);
  assert.ok(ids.includes('prd'));
  assert.ok(ids.includes('research-pdf'));
  assert.ok(ids.includes('public-guide'));
  assert.ok(!ids.includes('api'));
});

test('adding one document includes only that document', () => {
  const state = addContextSelection(createInitialState(), 'document', 'tencent-plan');
  assert.deepEqual(getContextDocuments(state).map((document) => document.id), ['tencent-plan']);
});

test('multiple context entries form a deduplicated document union', () => {
  let state = addContextSelection(createInitialState(), 'directory', 'requirements');
  state = addContextSelection(state, 'document', 'prd');
  state = addContextSelection(state, 'document', 'api');
  const ids = getContextDocuments(state).map((document) => document.id);
  assert.equal(ids.filter((id) => id === 'prd').length, 1);
  assert.ok(ids.includes('research-pdf'));
  assert.ok(ids.includes('api'));
});

test('left click preview selection does not change agent context', () => {
  let state = createInitialState();
  const key = getContextKey(state);
  state = selectDirectory(state, 'development');
  state = selectDocument(state, 'api');
  assert.equal(getContextKey(state), key);
  assert.equal(getContextDocuments(state).length, state.project.documents.length);
});

test('sessions are isolated by canonical context selection set', () => {
  let state = submitQuestion(createInitialState(), '总结项目内容');
  const projectKey = getContextKey(state);
  state = addContextSelection(state, 'document', 'prd');
  state = submitQuestion(state, '总结文件内容');
  const documentKey = getContextKey(state);
  assert.notEqual(projectKey, documentKey);
  assert.equal(state.sessions[projectKey].messages[0].content, '总结项目内容');
  assert.equal(state.sessions[documentKey].messages[0].content, '总结文件内容');
});

test('project selection limits online candidates to five', () => {
  const state = applyScenario(createInitialState(), 'online-limit');
  const selection = selectSourcesForQuestion(state, '在线文档 项目');
  assert.equal(selection.included.filter((source) => source.sourceType === 'online').length, ONLINE_SOURCE_LIMIT);
  assert.equal(selection.omitted.length, 1);
});

test('login expiry and timeout remain traceable degradation states', () => {
  const loginState = applyScenario(createInitialState(), 'login-required');
  const loginSource = selectSourcesForQuestion(loginState, '内部接口规范').included.find((source) => source.id === 'login-spec');
  assert.equal(loginSource.readStatus, 'login-required');
  assert.equal(loginSource.contentIncluded, false);

  const timeoutState = applyScenario(createInitialState(), 'timeout');
  const timeoutSource = selectSourcesForQuestion(timeoutState, '在线测试看板').included.find((source) => source.id === 'timeout-board');
  assert.equal(timeoutSource.readStatus, 'timeout');
  assert.match(timeoutSource.reason, /15 秒/);
});

test('refusing online authorization degrades every online source to metadata', () => {
  let state = applyScenario(createInitialState(), 'authorization-refused');
  state = submitQuestion(state, '总结在线文档');
  assert.ok(state.authorizationRequest);
  state = resolveAuthorization(state, false);
  const onlineSources = currentSession(state).sources.filter((source) => source.sourceType === 'online');
  assert.ok(onlineSources.length > 0);
  assert.ok(onlineSources.every((source) => source.readStatus === 'metadata-only'));
});

test('model failure preserves the question and sources for retry', () => {
  let state = applyScenario(createInitialState(), 'model-failure');
  state = submitQuestion(state, '查找项目中的 API 约束');
  const session = currentSession(state);
  assert.equal(session.messages.at(-1).role, 'user');
  assert.match(session.error, /可重新生成/);
  assert.ok(session.sources.length > 0);
});

test('removing and clearing context selections restore the whole project', () => {
  let state = addContextSelection(createInitialState(), 'directory', 'requirements');
  state = addContextSelection(state, 'document', 'api');
  state = removeContextSelection(state, 'document', 'api');
  assert.deepEqual(state.contextSelections, [{ kind: 'directory', id: 'requirements' }]);
  state = clearContextSelections(state);
  assert.deepEqual(state.contextSelections, []);
  assert.equal(getContextDocuments(state).length, state.project.documents.length);
});

test('clearing a session does not remove other context sessions', () => {
  let state = submitQuestion(createInitialState(), '项目问题');
  const projectKey = getContextKey(state);
  state = addContextSelection(state, 'document', 'prd');
  state = submitQuestion(state, '文件问题');
  const documentKey = getContextKey(state);
  state = clearCurrentSession(state);
  assert.ok(state.sessions[projectKey]);
  assert.equal(state.sessions[documentKey], undefined);
});

test('provider presets support OpenAI, DeepSeek, Kimi, and custom', () => {
  assert.deepEqual(Object.keys(PROVIDER_PRESETS), ['openai', 'deepseek', 'kimi', 'custom']);
  let state = createInitialState();
  state = setProvider(state, 'kimi');
  assert.equal(state.provider.baseUrl, 'https://api.moonshot.cn/v1');
  state = setProvider(state, 'custom');
  assert.equal(state.provider.baseUrl, '');
});

test('prototype HTML exposes every required scenario without real fetch calls', async () => {
  const html = await readFile(new URL('./index.html', import.meta.url), 'utf8');
  const app = await readFile(new URL('./prototype-app.js', import.meta.url), 'utf8');
  for (const testId of [
    'scenario-online-success', 'scenario-login-required', 'scenario-timeout', 'scenario-online-limit',
    'scenario-context-truncated', 'scenario-authorization-refused', 'scenario-model-failure', 'toggle-layout'
  ]) {
    assert.match(html, new RegExp(`data-testid=["']${testId}["']`));
  }
  assert.match(html, /id=["']context-menu-root["']/);
  assert.doesNotMatch(app, /data-scope|scopeButton|项目.*目录.*文件/);
  assert.match(app, /添加到上下文/);
  assert.doesNotMatch(app, /\bfetch\s*\(/);
  assert.doesNotMatch(app, /XMLHttpRequest|WebSocket/);
});
