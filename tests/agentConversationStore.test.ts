import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AgentConversationStore,
  AgentConversationStoreError
} from '../src/main/services/agentConversationStore';
import type { AgentConversation, AgentConversationMessage } from '../src/shared/types';

describe('AgentConversationStore', () => {
  let storageRoot: string;
  let store: AgentConversationStore;

  beforeEach(async () => {
    storageRoot = await mkdtemp(join(tmpdir(), 'project-docs-agent-conversations-'));
    store = new AgentConversationStore(storageRoot);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(storageRoot, { recursive: true, force: true });
  });

  it('creates a project-scoped idle conversation in the user-data storage layout', async () => {
    const conversation = await store.create({
      projectId: 'project-1',
      contextSelections: [
        { kind: 'document', id: 'document-2' },
        { kind: 'directory', id: 'directory-1' },
        { kind: 'document', id: 'document-2' }
      ]
    });

    expect(conversation).toMatchObject({
      projectId: 'project-1',
      title: '新对话',
      status: 'idle',
      messageCount: 0,
      messages: []
    });
    expect(conversation.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(conversation.contextSelections).toEqual([
      { kind: 'directory', id: 'directory-1' },
      { kind: 'document', id: 'document-2' }
    ]);

    const filePath = conversationFilePath(storageRoot, 'project-1', conversation.id);
    const persisted = JSON.parse(await readFile(filePath, 'utf-8')) as AgentConversation;
    expect(persisted).toEqual(conversation);
  });

  it('lists conversations by updatedAt descending and returns summaries only', async () => {
    const older = await store.create({ projectId: 'project-1', contextSelections: [] });
    const newer = await store.create({ projectId: 'project-1', contextSelections: [] });
    await store.save({
      ...older,
      updatedAt: '2026-07-20T00:00:00.000Z',
      messages: [createMessage('older-message', `较早的问题\n${'长内容'.repeat(40)}`)],
      messageCount: 999
    });
    await store.save({ ...newer, updatedAt: '2026-07-21T00:00:00.000Z' });

    const summaries = await store.list('project-1');

    expect(summaries.map((summary) => summary.id)).toEqual([newer.id, older.id]);
    expect(summaries[1].messageCount).toBe(1);
    expect(summaries[1].lastMessagePreview).toHaveLength(80);
    expect(summaries[1].lastMessagePreview).not.toContain('\n');
    expect(summaries[1]).not.toHaveProperty('messages');
  });

  it('restores saved conversations after constructing a new store instance', async () => {
    const created = await store.create({
      projectId: 'restart-project',
      contextSelections: [{ kind: 'directory', id: 'requirements' }]
    });
    const saved = await store.save({
      ...created,
      status: 'failed',
      lastError: '模型连接失败',
      updatedAt: '2026-07-21T08:00:00.000Z',
      messages: [createMessage('question-1', '总结需求')],
      messageCount: 1
    });

    const restartedStore = new AgentConversationStore(storageRoot);

    await expect(restartedStore.get('restart-project', created.id)).resolves.toEqual(saved);
    await expect(restartedStore.list('restart-project')).resolves.toHaveLength(1);
  });

  it('renames and deletes a conversation without affecting another project', async () => {
    const projectOne = await store.create({ projectId: 'project-1', contextSelections: [] });
    const projectTwo = await store.create({ projectId: 'project-2', contextSelections: [] });

    const renamed = await store.rename({
      projectId: 'project-1',
      conversationId: projectOne.id,
      title: '需求梳理'
    });
    expect(renamed.title).toBe('需求梳理');
    expect(await store.get('project-1', projectOne.id)).toMatchObject({ title: '需求梳理' });
    await expect(store.get('project-2', projectOne.id)).rejects.toMatchObject({ code: 'not-found' });

    await store.delete({ projectId: 'project-1', conversationId: projectOne.id });

    await expect(store.get('project-1', projectOne.id)).rejects.toMatchObject({ code: 'not-found' });
    await expect(store.get('project-2', projectTwo.id)).resolves.toMatchObject({ id: projectTwo.id });
  });

  it('rejects project and conversation ids that could escape their storage directories', async () => {
    await expect(store.list('../outside')).rejects.toMatchObject({ code: 'invalid-id' });
    await expect(store.create({ projectId: '..', contextSelections: [] })).rejects.toMatchObject({ code: 'invalid-id' });
    await expect(store.get('project-1', '../conversation')).rejects.toMatchObject({ code: 'invalid-id' });
    await expect(store.delete({ projectId: 'project-1', conversationId: 'folder/conversation' })).rejects.toMatchObject({
      code: 'invalid-id'
    });
  });

  it('rejects a conversation whose stored project or conversation id does not match its path', async () => {
    const conversation = await store.create({ projectId: 'project-1', contextSelections: [] });
    const filePath = conversationFilePath(storageRoot, 'project-1', conversation.id);
    await writeFile(filePath, `${JSON.stringify({ ...conversation, projectId: 'project-2' }, null, 2)}\n`, 'utf-8');

    await expect(store.get('project-1', conversation.id)).rejects.toMatchObject({
      code: 'invalid-data',
      filePath
    });
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(store.list('project-1')).resolves.toEqual([]);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining(filePath));
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('errorType=invalid-data'));
  });

  it('lists valid conversations while preserving and warning about a corrupted JSON file', async () => {
    const validConversation = await store.create({ projectId: 'project-1', contextSelections: [] });
    const directoryPath = join(storageRoot, 'projects', 'project-1', 'conversations');
    const corruptedFilePath = join(directoryPath, 'broken-conversation.json');
    const corruptedContent = '{ invalid json';
    await writeFile(corruptedFilePath, corruptedContent, 'utf-8');
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const summaries = await store.list('project-1');

    expect(summaries.map((summary) => summary.id)).toEqual([validConversation.id]);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining(corruptedFilePath));
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('errorType=corrupt-json'));
    await expect(readFile(corruptedFilePath, 'utf-8')).resolves.toBe(corruptedContent);
    await expect(store.get('project-1', 'broken-conversation')).rejects.toMatchObject({
      code: 'corrupt-json',
      filePath: corruptedFilePath
    });
  });

  it('reports corrupted JSON with its file path and never overwrites the damaged file', async () => {
    const directoryPath = join(storageRoot, 'projects', 'project-1', 'conversations');
    const filePath = join(directoryPath, 'broken-conversation.json');
    await mkdir(directoryPath, { recursive: true });
    await writeFile(filePath, '{ invalid json', 'utf-8');

    let capturedError: unknown;
    try {
      await store.get('project-1', 'broken-conversation');
    } catch (error) {
      capturedError = error;
    }

    expect(capturedError).toBeInstanceOf(AgentConversationStoreError);
    expect(capturedError).toMatchObject({ code: 'corrupt-json', filePath });
    expect(String((capturedError as Error).message)).toContain(filePath);
    await expect(readFile(filePath, 'utf-8')).resolves.toBe('{ invalid json');
  });

  it('persists only the declared conversation, message, source, and step fields', async () => {
    const created = await store.create({ projectId: 'project-1', contextSelections: [] });
    const message = {
      ...createMessage('assistant-1', '回答内容', 'assistant'),
      sources: [{
        documentId: 'document-1',
        title: '需求说明',
        projectRelativePath: '需求阶段/需求说明.md',
        sourceType: 'local' as const,
        readStatus: 'included' as const,
        contentIncluded: true,
        rawDocumentContent: '不应持久化的文档正文'
      }],
      steps: [{
        id: 'step-1',
        kind: 'read' as const,
        title: '读取文档',
        status: 'completed' as const,
        createdAt: '2026-07-21T00:00:00.000Z',
        completedAt: '2026-07-21T00:00:01.000Z',
        apiKey: 'step-secret'
      }],
      rawContext: '不应持久化的上下文正文'
    };
    const unsafeConversation = {
      ...created,
      apiKey: 'top-level-secret',
      documentBodies: ['不应持久化'],
      messages: [message],
      messageCount: 1
    } as AgentConversation;

    await store.save(unsafeConversation);

    const raw = await readFile(conversationFilePath(storageRoot, 'project-1', created.id), 'utf-8');
    expect(raw).toContain('回答内容');
    expect(raw).toContain('需求阶段/需求说明.md');
    expect(raw).toContain('读取文档');
    expect(raw).not.toContain('top-level-secret');
    expect(raw).not.toContain('step-secret');
    expect(raw).not.toContain('不应持久化');
    expect(raw).not.toContain('rawContext');
    expect(raw).not.toContain('rawDocumentContent');
  });

  it('uses atomic replacement and leaves no temporary files after create, save, or rename', async () => {
    const conversation = await store.create({ projectId: 'project-1', contextSelections: [] });
    await store.save({ ...conversation, messages: [createMessage('message-1', '测试')] });
    await store.rename({ projectId: 'project-1', conversationId: conversation.id, title: '原子写入测试' });

    const entries = await readdir(join(storageRoot, 'projects', 'project-1', 'conversations'));
    expect(entries).toEqual([`${conversation.id}.json`]);
  });

  it('returns an empty list when a project has no conversation directory', async () => {
    await expect(store.list('empty-project')).resolves.toEqual([]);
  });

  it('truncates a message and everything after it, resetting the conversation to idle', async () => {
    const created = await store.create({ projectId: 'project-1', contextSelections: [] });
    await store.save({
      ...created,
      status: 'failed',
      lastError: '模型连接失败',
      messageCount: 4,
      messages: [
        createMessage('user-1', '第一个问题'),
        createMessage('assistant-1', '第一个回答', 'assistant'),
        createMessage('user-2', '第二个问题'),
        createMessage('assistant-2', '第二个回答', 'assistant')
      ]
    });

    const truncated = await store.truncateFromMessage({
      projectId: 'project-1',
      conversationId: created.id,
      messageId: 'user-2'
    });

    expect(truncated.messages.map((message) => message.id)).toEqual(['user-1', 'assistant-1']);
    expect(truncated.messageCount).toBe(2);
    expect(truncated.status).toBe('idle');
    expect(truncated).not.toHaveProperty('lastError');

    const persisted = JSON.parse(
      await readFile(conversationFilePath(storageRoot, 'project-1', created.id), 'utf-8')
    ) as AgentConversation;
    expect(persisted.messages.map((message) => message.id)).toEqual(['user-1', 'assistant-1']);
  });

  it('rejects truncation when the target message id is unknown', async () => {
    const created = await store.create({ projectId: 'project-1', contextSelections: [] });
    await store.save({ ...created, messages: [createMessage('user-1', '唯一的问题')], messageCount: 1 });

    await expect(
      store.truncateFromMessage({ projectId: 'project-1', conversationId: created.id, messageId: 'missing' })
    ).rejects.toMatchObject({ code: 'not-found' });
  });
});

function conversationFilePath(root: string, projectId: string, conversationId: string): string {
  return join(root, 'projects', projectId, 'conversations', `${conversationId}.json`);
}

function createMessage(
  id: string,
  content: string,
  role: AgentConversationMessage['role'] = 'user'
): AgentConversationMessage {
  return {
    id,
    role,
    content,
    createdAt: '2026-07-21T00:00:00.000Z',
    status: 'completed'
  };
}
