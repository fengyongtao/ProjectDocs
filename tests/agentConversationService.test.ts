import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentAnswer, AgentRunStep, ProjectDetails } from '../src/shared/types';
import { AgentConversationService } from '../src/main/services/agentConversationService';
import { AgentConversationStore } from '../src/main/services/agentConversationStore';
import type { askProjectAgent } from '../src/main/services/projectAgent';

describe('AgentConversationService', () => {
  let storagePath: string;
  let store: AgentConversationStore;

  beforeEach(async () => {
    storagePath = await mkdtemp(join(tmpdir(), 'project-docs-agent-service-'));
    store = new AgentConversationStore(storagePath);
  });

  afterEach(async () => {
    await rm(storagePath, { recursive: true, force: true });
  });

  it('persists the user question, observable tool steps, answer and sources', async () => {
    const runAgent: typeof askProjectAgent = async (_details, _input, _config, dependencies = {}) => {
      const started: AgentRunStep = {
        id: 'search-1',
        kind: 'search',
        title: '搜索项目文档',
        status: 'running',
        createdAt: '2026-07-21T00:00:00.000Z'
      };
      await dependencies.onStep?.(started);
      await dependencies.onStep?.({
        ...started,
        status: 'completed',
        detail: '命中 1 个文档',
        completedAt: '2026-07-21T00:00:01.000Z'
      });
      return createAnswer();
    };
    const service = new AgentConversationService(store, runAgent);
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });

    const completed = await service.sendMessage({
      projectId: 'project-1',
      conversationId: conversation.id,
      question: '项目范围是什么？'
    }, createRunContext());

    expect(completed.status).toBe('idle');
    expect(completed.title).toBe('项目范围是什么？');
    expect(completed.messages).toHaveLength(2);
    expect(completed.messages[0]).toMatchObject({ role: 'user', status: 'completed', content: '项目范围是什么？' });
    expect(completed.messages[1]).toMatchObject({
      role: 'assistant',
      status: 'completed',
      content: '只支持项目内问答',
      sources: [{ documentId: 'scope' }]
    });
    expect(completed.messages[1]?.steps?.find((step) => step.id === 'search-1'))
      .toMatchObject({ status: 'completed', detail: '命中 1 个文档' });

    const reloaded = await new AgentConversationService(new AgentConversationStore(storagePath)).get(
      'project-1',
      conversation.id
    );
    expect(reloaded.messages).toEqual(completed.messages);
  });

  it('keeps the question and a traceable error when the model run fails', async () => {
    const runAgent: typeof askProjectAgent = async () => {
      throw new Error('大模型 API 返回 401：invalid key');
    };
    const service = new AgentConversationService(store, runAgent);
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });

    const failed = await service.sendMessage({
      projectId: 'project-1',
      conversationId: conversation.id,
      question: '读取需求'
    }, createRunContext());

    expect(failed.status).toBe('failed');
    expect(failed.messages[0]?.content).toBe('读取需求');
    expect(failed.messages[1]).toMatchObject({
      role: 'assistant',
      status: 'failed',
      error: '大模型 API 返回 401：invalid key'
    });
    expect((await store.get('project-1', conversation.id)).lastError).toContain('invalid key');
  });

  it('builds model history from persisted completed messages instead of renderer input', async () => {
    const capturedHistoryLengths: number[] = [];
    const runAgent: typeof askProjectAgent = async (_details, input) => {
      capturedHistoryLengths.push(input.history.length);
      return createAnswer();
    };
    const service = new AgentConversationService(store, runAgent);
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });

    await service.sendMessage({
      projectId: 'project-1', conversationId: conversation.id, question: '第一个问题'
    }, createRunContext());
    await service.sendMessage({
      projectId: 'project-1', conversationId: conversation.id, question: '第二个问题'
    }, createRunContext());

    expect(capturedHistoryLengths).toEqual([0, 2]);
  });

  it('continues in the service when no panel is awaiting and can be cancelled explicitly', async () => {
    let notifyStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const runAgent: typeof askProjectAgent = async (_details, _input, _config, dependencies = {}) => {
      notifyStarted?.();
      return new Promise<AgentAnswer>((_resolve, reject) => {
        dependencies.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    };
    const service = new AgentConversationService(store, runAgent);
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });
    const pendingRun = service.sendMessage({
      projectId: 'project-1', conversationId: conversation.id, question: '长时间查询'
    }, createRunContext());
    await started;

    await expect(service.delete({ projectId: 'project-1', conversationId: conversation.id }))
      .rejects.toThrow('请先停止');
    const cancelledSnapshot = await service.cancel({
      projectId: 'project-1', conversationId: conversation.id
    });
    const completedRun = await pendingRun;

    expect(cancelledSnapshot.status).toBe('cancelled');
    expect(completedRun.status).toBe('cancelled');
    expect((await store.get('project-1', conversation.id)).messages.at(-1)).toMatchObject({
      status: 'cancelled',
      error: '本轮文档查询已停止'
    });
  });

  it('keeps cancellation as the terminal state even when the model runner resolves after abort', async () => {
    let notifyStarted: (() => void) | undefined;
    let finishRun: ((answer: AgentAnswer) => void) | undefined;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const service = new AgentConversationService(store, async () => {
      notifyStarted?.();
      return new Promise<AgentAnswer>((resolve) => {
        finishRun = resolve;
      });
    });
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });
    const pendingRun = service.sendMessage({
      projectId: 'project-1', conversationId: conversation.id, question: '取消后仍返回'
    }, createRunContext());
    await started;

    const cancelled = await service.cancel({
      projectId: 'project-1', conversationId: conversation.id
    });
    finishRun?.(createAnswer());
    const finalConversation = await pendingRun;

    expect(cancelled.status).toBe('cancelled');
    expect(finalConversation.status).toBe('cancelled');
    expect(finalConversation.messages.at(-1)).toMatchObject({
      status: 'cancelled',
      error: '本轮文档查询已停止'
    });
  });

  it('reserves a conversation before the first await so concurrent sends cannot overwrite messages', async () => {
    let notifyStarted: (() => void) | undefined;
    let finishRun: ((answer: AgentAnswer) => void) | undefined;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const runAgent: typeof askProjectAgent = async () => {
      notifyStarted?.();
      return new Promise<AgentAnswer>((resolve) => {
        finishRun = resolve;
      });
    };
    const service = new AgentConversationService(store, runAgent);
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });

    const firstRun = service.sendMessage({
      projectId: 'project-1', conversationId: conversation.id, question: '第一个问题'
    }, createRunContext());
    await expect(service.sendMessage({
      projectId: 'project-1', conversationId: conversation.id, question: '并发问题'
    }, createRunContext())).rejects.toThrow('已有正在执行');
    await started;
    finishRun?.(createAnswer());

    const completed = await firstRun;
    expect(completed.messages).toHaveLength(2);
    expect(completed.messages[0]?.content).toBe('第一个问题');
    expect(completed.messages.some((message) => message.content === '并发问题')).toBe(false);
  });

  it('prevents a running answer from overwriting a renamed conversation title', async () => {
    let notifyStarted: (() => void) | undefined;
    let finishRun: ((answer: AgentAnswer) => void) | undefined;
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });
    const service = new AgentConversationService(store, async () => {
      notifyStarted?.();
      return new Promise<AgentAnswer>((resolve) => {
        finishRun = resolve;
      });
    });
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });
    const pendingRun = service.sendMessage({
      projectId: 'project-1', conversationId: conversation.id, question: '正在运行的问题'
    }, createRunContext());
    await started;

    await expect(service.rename({
      projectId: 'project-1', conversationId: conversation.id, title: '运行时重命名'
    })).rejects.toThrow('停止后再重命名');
    finishRun?.(createAnswer());
    await pendingRun;

    const renamed = await service.rename({
      projectId: 'project-1', conversationId: conversation.id, title: '最终标题'
    });
    expect(renamed.title).toBe('最终标题');
    expect((await store.get('project-1', conversation.id)).title).toBe('最终标题');
  });

  it('marks a persisted running conversation as interrupted after application restart', async () => {
    const conversation = await store.create({ projectId: 'project-1', contextSelections: [] });
    conversation.status = 'running';
    conversation.messages = [{
      id: 'assistant-pending',
      role: 'assistant',
      content: '',
      status: 'pending',
      createdAt: '2026-07-21T00:00:00.000Z'
    }];
    conversation.messageCount = 1;
    await store.save(conversation);

    const restartedService = new AgentConversationService(new AgentConversationStore(storagePath));
    const interrupted = await restartedService.get('project-1', conversation.id);

    expect(interrupted.status).toBe('interrupted');
    expect(interrupted.messages[0]).toMatchObject({ status: 'interrupted' });
    expect(interrupted.lastError).toContain('应用退出或窗口重载');
  });

  it('never writes model credentials or transient document evidence into conversation storage', async () => {
    const service = new AgentConversationService(store, async () => createAnswer());
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });
    await service.sendMessage({
      projectId: 'project-1', conversationId: conversation.id, question: '检查存储边界'
    }, createRunContext());

    const filePath = join(storagePath, 'projects', 'project-1', 'conversations', `${conversation.id}.json`);
    const serialized = await readFile(filePath, 'utf-8');
    expect(serialized).not.toContain('secret-key');
    expect(serialized).not.toContain('文档正文不应持久化');
    expect(serialized).toContain('检查存储边界');
  });

  it('streams assistant tokens into the pending message and pushes them through onUpdate', async () => {
    const runAgent: typeof askProjectAgent = async (_details, _input, _config, dependencies = {}) => {
      dependencies.onToken?.('部分');
      dependencies.onToken?.('回答');
      return createAnswer();
    };
    const service = new AgentConversationService(store, runAgent);
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });

    const streamedContents: string[] = [];
    const completed = await service.sendMessage(
      { projectId: 'project-1', conversationId: conversation.id, question: '流式问题' },
      {
        ...createRunContext(),
        onUpdate: (updated) => {
          streamedContents.push(updated.messages.at(-1)?.content ?? '');
        }
      }
    );

    // The first streamed delta reaches the renderer before the run resolves.
    expect(streamedContents.some((content) => content.startsWith('部分'))).toBe(true);
    // The authoritative answer overwrites the interim streamed text once complete.
    expect(completed.messages.at(-1)?.content).toBe('只支持项目内问答');
  });

  it('edits a user message by truncating from it and re-running the query', async () => {
    const questionsAsked: string[] = [];
    const runAgent: typeof askProjectAgent = async (_details, input) => {
      questionsAsked.push(input.question);
      return createAnswer();
    };
    const service = new AgentConversationService(store, runAgent);
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });

    await service.sendMessage(
      { projectId: 'project-1', conversationId: conversation.id, question: '第一个问题' },
      createRunContext()
    );
    await service.sendMessage(
      { projectId: 'project-1', conversationId: conversation.id, question: '第二个问题' },
      createRunContext()
    );
    const afterTwoTurns = await service.get('project-1', conversation.id);
    const secondUserMessage = afterTwoTurns.messages.find(
      (message) => message.role === 'user' && message.content === '第二个问题'
    );
    expect(secondUserMessage).toBeDefined();

    const edited = await service.editMessage(
      {
        projectId: 'project-1',
        conversationId: conversation.id,
        messageId: secondUserMessage!.id,
        question: '修改后的第二个问题'
      },
      createRunContext()
    );

    expect(edited.messages.map((message) => message.content)).toEqual([
      '第一个问题',
      '只支持项目内问答',
      '修改后的第二个问题',
      '只支持项目内问答'
    ]);
    expect(questionsAsked).toEqual(['第一个问题', '第二个问题', '修改后的第二个问题']);
  });

  it('refuses to edit an assistant message', async () => {
    const service = new AgentConversationService(store, async () => createAnswer());
    const conversation = await service.create({ projectId: 'project-1', contextSelections: [] });
    const sent = await service.sendMessage(
      { projectId: 'project-1', conversationId: conversation.id, question: '只支持编辑用户问题' },
      createRunContext()
    );
    const assistantMessage = sent.messages.find((message) => message.role === 'assistant');
    expect(assistantMessage).toBeDefined();

    await expect(
      service.editMessage(
        {
          projectId: 'project-1',
          conversationId: conversation.id,
          messageId: assistantMessage!.id,
          question: '试图编辑助手回答'
        },
        createRunContext()
      )
    ).rejects.toThrow('只能编辑自己发送的问题');
  });
});

function createRunContext() {
  return {
    details: createProjectDetails(),
    model: { baseUrl: 'https://example.com/v1', model: 'test-model', apiKey: 'secret-key' }
  };
}

function createProjectDetails(): ProjectDetails {
  const timestamp = '2026-07-21T00:00:00.000Z';
  return {
    project: { id: 'project-1', name: '测试项目', path: 'C:/project', createdAt: timestamp, updatedAt: timestamp },
    treeNodes: [],
    documents: []
  };
}

function createAnswer(): AgentAnswer {
  return {
    content: '只支持项目内问答',
    sources: [{
      documentId: 'scope',
      title: '范围',
      projectRelativePath: '需求/范围.md',
      sourceType: 'local',
      readStatus: 'included',
      contentIncluded: true
    }],
    truncated: false,
    omittedDocumentCount: 0,
    steps: [{
      id: 'answer',
      kind: 'answer',
      title: '生成回答',
      status: 'completed',
      createdAt: '2026-07-21T00:00:01.000Z',
      completedAt: '2026-07-21T00:00:02.000Z'
    }]
  };
}
