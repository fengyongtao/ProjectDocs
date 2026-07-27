import { randomUUID } from 'node:crypto';
import type {
  AgentChatMessage,
  AgentConversation,
  AgentConversationMessage,
  AgentConversationSummary,
  AgentRunStep,
  CancelAgentConversationRunInput,
  CreateAgentConversationInput,
  DeleteAgentConversationInput,
  EditAgentConversationMessageInput,
  ProjectDetails,
  RenameAgentConversationInput,
  SendAgentConversationMessageInput
} from '../../shared/types';
import { AgentConversationStore } from './agentConversationStore';
import type { AgentModelConfig } from './agentModelClient';
import {
  askProjectAgent,
  MAX_AGENT_QUESTION_CHARACTERS,
  type AgentRuntimeDependencies
} from './projectAgent';

const MAX_PERSISTED_HISTORY_MESSAGES = 12;
const MAX_PERSISTED_HISTORY_CHARACTERS = 40_000;
const DEFAULT_CONVERSATION_TITLE = '新对话';
const STREAM_EMIT_INTERVAL_MS = 60;

interface ActiveAgentRun {
  controller: AbortController;
  conversation: AgentConversation;
  assistantMessageId: string;
  saveChain: Promise<AgentConversation>;
  streamedContent: string;
  lastEmitAt: number;
  onUpdate?: (conversation: AgentConversation) => void;
}

export interface AgentConversationRunContext {
  details: ProjectDetails;
  model: AgentModelConfig;
  runtime?: Omit<AgentRuntimeDependencies, 'signal' | 'onStep' | 'onToken'>;
  onUpdate?: (conversation: AgentConversation) => void;
}

/**
 * Owns the durable conversation lifecycle. Renderer components may unmount while
 * a run is active; the model/tool loop continues here and always writes its final state.
 */
export class AgentConversationService {
  private readonly activeRuns: Map<string, ActiveAgentRun> = new Map<string, ActiveAgentRun>();
  private readonly busyConversationKeys: Set<string> = new Set<string>();

  constructor(
    private readonly store: AgentConversationStore,
    private readonly runAgent: typeof askProjectAgent = askProjectAgent
  ) {}

  async list(projectId: string): Promise<AgentConversationSummary[]> {
    const summaries = await this.store.list(projectId);
    let normalized = false;
    for (const summary of summaries) {
      if (summary.status === 'running' && !this.busyConversationKeys.has(createRunKey(projectId, summary.id))) {
        const conversation = await this.store.get(projectId, summary.id);
        await this.interruptStaleConversation(conversation);
        normalized = true;
      }
    }
    return normalized ? this.store.list(projectId) : summaries;
  }

  create(input: CreateAgentConversationInput): Promise<AgentConversation> {
    return this.store.create(input);
  }

  async get(projectId: string, conversationId: string): Promise<AgentConversation> {
    const conversation = await this.store.get(projectId, conversationId);
    if (conversation.status === 'running' && !this.busyConversationKeys.has(createRunKey(projectId, conversationId))) {
      return this.interruptStaleConversation(conversation);
    }
    return conversation;
  }

  async rename(input: RenameAgentConversationInput): Promise<AgentConversation> {
    const runKey = createRunKey(input.projectId, input.conversationId);
    this.reserveConversation(runKey, '当前会话正在查询文档，请停止后再重命名');
    try {
      return await this.store.rename(input);
    } finally {
      this.busyConversationKeys.delete(runKey);
    }
  }

  async delete(input: DeleteAgentConversationInput): Promise<void> {
    const runKey = createRunKey(input.projectId, input.conversationId);
    this.reserveConversation(runKey, '当前会话正在查询文档，请先停止后再删除');
    try {
      await this.store.delete(input);
    } finally {
      this.busyConversationKeys.delete(runKey);
    }
  }

  async sendMessage(
    input: SendAgentConversationMessageInput,
    runContext: AgentConversationRunContext
  ): Promise<AgentConversation> {
    const question = input.question.trim();
    if (!question) {
      throw new Error('问题不能为空');
    }
    if (question.length > MAX_AGENT_QUESTION_CHARACTERS) {
      throw new Error(`问题不能超过 ${MAX_AGENT_QUESTION_CHARACTERS.toLocaleString('en-US')} 个字符`);
    }

    const runKey = createRunKey(input.projectId, input.conversationId);
    this.reserveConversation(runKey, '当前会话已有正在执行的文档查询');
    let activeRun: ActiveAgentRun | undefined;
    try {
      let conversation = await this.get(input.projectId, input.conversationId);
      if (conversation.projectId !== runContext.details.project.id) {
        throw new Error('会话所属项目与当前项目不一致');
      }

      const history = createModelHistory(conversation.messages);
      const createdAt = new Date().toISOString();
      const userMessage: AgentConversationMessage = {
        id: randomUUID(),
        role: 'user',
        content: question,
        createdAt,
        status: 'completed'
      };
      const assistantMessage: AgentConversationMessage = {
        id: randomUUID(),
        role: 'assistant',
        content: '',
        createdAt,
        status: 'pending',
        steps: []
      };
      conversation = {
        ...conversation,
        title: conversation.messages.length === 0 && conversation.title === DEFAULT_CONVERSATION_TITLE
          ? createConversationTitle(question)
          : conversation.title,
        status: 'running',
        messageCount: conversation.messages.length + 2,
        updatedAt: createdAt,
        messages: [...conversation.messages, userMessage, assistantMessage]
      };
      delete conversation.lastError;
      conversation = await this.store.save(conversation);

      const controller = new AbortController();
      activeRun = {
        controller,
        conversation,
        assistantMessageId: assistantMessage.id,
        saveChain: Promise.resolve(conversation),
        streamedContent: '',
        lastEmitAt: 0,
        onUpdate: runContext.onUpdate
      };
      this.activeRuns.set(runKey, activeRun);

      try {
        const answer = await this.runAgent(
          runContext.details,
          {
            projectId: input.projectId,
            contextSelections: conversation.contextSelections,
            question,
            history
          },
          runContext.model,
          {
            ...runContext.runtime,
            signal: controller.signal,
            onStep: async (step) => {
              await this.updateRunStep(activeRun!, step);
            },
            onToken: (delta) => {
              this.appendStreamedContent(activeRun!, delta);
            }
          }
        );
        if (controller.signal.aborted) {
          throw new Error('智能问答已取消');
        }
        await activeRun.saveChain;
        if (controller.signal.aborted) {
          throw new Error('智能问答已取消');
        }
        updateAssistantMessage(activeRun.conversation, assistantMessage.id, (message) => ({
          ...message,
          content: answer.content,
          status: 'completed',
          sources: answer.sources,
          truncated: answer.truncated,
          omittedDocumentCount: answer.omittedDocumentCount,
          steps: mergeRunSteps(message.steps ?? [], answer.steps ?? [])
        }));
        activeRun.conversation.status = 'idle';
        activeRun.conversation.updatedAt = new Date().toISOString();
        delete activeRun.conversation.lastError;
        return await this.store.save(activeRun.conversation);
      } catch (error) {
        await activeRun.saveChain.catch(() => undefined);
        const cancelled = controller.signal.aborted;
        const errorMessage = cancelled ? '本轮文档查询已停止' : toErrorMessage(error);
        updateAssistantMessage(activeRun.conversation, assistantMessage.id, (message) => ({
          ...message,
          status: cancelled ? 'cancelled' : 'failed',
          error: errorMessage
        }));
        activeRun.conversation.status = cancelled ? 'cancelled' : 'failed';
        activeRun.conversation.lastError = errorMessage;
        activeRun.conversation.updatedAt = new Date().toISOString();
        return await this.store.save(activeRun.conversation);
      }
    } finally {
      this.activeRuns.delete(runKey);
      this.busyConversationKeys.delete(runKey);
    }
  }

  async cancel(input: CancelAgentConversationRunInput): Promise<AgentConversation> {
    const runKey = createRunKey(input.projectId, input.conversationId);
    const activeRun = this.activeRuns.get(runKey);
    if (!activeRun) {
      return this.get(input.projectId, input.conversationId);
    }

    activeRun.controller.abort();
    await activeRun.saveChain.catch(() => undefined);
    updateAssistantMessage(activeRun.conversation, activeRun.assistantMessageId, (message) => ({
      ...message,
      status: 'cancelled',
      error: '本轮文档查询已停止'
    }));
    activeRun.conversation.status = 'cancelled';
    activeRun.conversation.lastError = '本轮文档查询已停止';
    activeRun.conversation.updatedAt = new Date().toISOString();
    return this.store.save(activeRun.conversation);
  }

  /**
   * Edits a previously asked question: truncates the target user message and every
   * message after it, then reruns the main send flow with the revised question so the
   * trailing turn is regenerated instead of duplicated.
   */
  async editMessage(
    input: EditAgentConversationMessageInput,
    runContext: AgentConversationRunContext
  ): Promise<AgentConversation> {
    const question = input.question.trim();
    if (!question) {
      throw new Error('问题不能为空');
    }
    if (question.length > MAX_AGENT_QUESTION_CHARACTERS) {
      throw new Error(`问题不能超过 ${MAX_AGENT_QUESTION_CHARACTERS.toLocaleString('en-US')} 个字符`);
    }

    const runKey = createRunKey(input.projectId, input.conversationId);
    if (this.busyConversationKeys.has(runKey)) {
      throw new Error('当前会话正在查询文档，请停止后再编辑消息');
    }

    const conversation = await this.get(input.projectId, input.conversationId);
    if (conversation.projectId !== runContext.details.project.id) {
      throw new Error('会话所属项目与当前项目不一致');
    }
    const target = conversation.messages.find((message) => message.id === input.messageId);
    if (!target) {
      throw new Error(`无法找到要编辑的会话消息：${input.messageId}`);
    }
    if (target.role !== 'user') {
      throw new Error('只能编辑自己发送的问题');
    }

    await this.store.truncateFromMessage({
      projectId: input.projectId,
      conversationId: input.conversationId,
      messageId: input.messageId
    });

    return this.sendMessage(
      {
        projectId: input.projectId,
        conversationId: input.conversationId,
        question
      },
      runContext
    );
  }

  private async updateRunStep(activeRun: ActiveAgentRun, step: AgentRunStep): Promise<void> {
    // A new tool round clears any transient preamble text the model streamed before
    // deciding to call a tool, so only the final answer remains in the message body.
    if ((step.kind === 'search' || step.kind === 'read') && activeRun.streamedContent) {
      activeRun.streamedContent = '';
      updateAssistantMessage(activeRun.conversation, activeRun.assistantMessageId, (message) => ({
        ...message,
        content: ''
      }));
    }
    updateAssistantMessage(activeRun.conversation, activeRun.assistantMessageId, (message) => {
      const steps = [...(message.steps ?? [])];
      const existingIndex = steps.findIndex((candidate) => candidate.id === step.id);
      if (existingIndex >= 0) {
        steps[existingIndex] = step;
      } else {
        steps.push(step);
      }
      return { ...message, steps };
    });
    activeRun.conversation.updatedAt = new Date().toISOString();
    this.emitConversationUpdate(activeRun, true);
    activeRun.saveChain = activeRun.saveChain
      .catch(() => activeRun.conversation)
      .then(() => this.store.save(activeRun.conversation));
    await activeRun.saveChain;
  }

  private appendStreamedContent(activeRun: ActiveAgentRun, delta: string): void {
    if (!delta) {
      return;
    }
    activeRun.streamedContent += delta;
    const nextContent = activeRun.streamedContent;
    updateAssistantMessage(activeRun.conversation, activeRun.assistantMessageId, (message) => ({
      ...message,
      content: nextContent
    }));
    activeRun.conversation.updatedAt = new Date().toISOString();
    this.emitConversationUpdate(activeRun, false);
  }

  private emitConversationUpdate(activeRun: ActiveAgentRun, force: boolean): void {
    if (!activeRun.onUpdate) {
      return;
    }
    const now = Date.now();
    if (!force && now - activeRun.lastEmitAt < STREAM_EMIT_INTERVAL_MS) {
      return;
    }
    activeRun.lastEmitAt = now;
    activeRun.onUpdate(activeRun.conversation);
  }

  private async interruptStaleConversation(conversation: AgentConversation): Promise<AgentConversation> {
    const error = '上次文档查询因应用退出或窗口重载而中断，可以重新发送问题';
    const messages = [...conversation.messages];
    const pendingIndex = findLastPendingAssistantIndex(messages);
    if (pendingIndex >= 0) {
      messages[pendingIndex] = {
        ...messages[pendingIndex],
        status: 'interrupted',
        error
      };
    }
    return this.store.save({
      ...conversation,
      status: 'interrupted',
      lastError: error,
      messages,
      messageCount: messages.length,
      updatedAt: new Date().toISOString()
    });
  }

  private reserveConversation(runKey: string, busyMessage: string): void {
    if (this.busyConversationKeys.has(runKey)) {
      throw new Error(busyMessage);
    }
    this.busyConversationKeys.add(runKey);
  }
}

function createModelHistory(messages: AgentConversationMessage[]): AgentChatMessage[] {
  const completedMessages = messages
    .filter((message) => message.status === 'completed' && message.content.trim())
    .slice(-MAX_PERSISTED_HISTORY_MESSAGES);
  const history: AgentChatMessage[] = [];
  let remainingCharacters = MAX_PERSISTED_HISTORY_CHARACTERS;
  for (let index = completedMessages.length - 1; index >= 0 && remainingCharacters > 0; index -= 1) {
    const message = completedMessages[index];
    const content = message.content.slice(-remainingCharacters);
    remainingCharacters -= content.length;
    history.unshift({ role: message.role, content });
  }
  return history;
}

function updateAssistantMessage(
  conversation: AgentConversation,
  messageId: string,
  update: (message: AgentConversationMessage) => AgentConversationMessage
): void {
  const index = conversation.messages.findIndex((message) => message.id === messageId && message.role === 'assistant');
  if (index < 0) {
    throw new Error(`无法找到智能体回答消息：${messageId}`);
  }
  conversation.messages[index] = update(conversation.messages[index]);
  conversation.messageCount = conversation.messages.length;
}

function findLastPendingAssistantIndex(messages: AgentConversationMessage[]): number {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'assistant' && messages[index].status === 'pending') {
      return index;
    }
  }
  return -1;
}

function mergeRunSteps(first: AgentRunStep[], second: AgentRunStep[]): AgentRunStep[] {
  const steps = new Map<string, AgentRunStep>();
  for (const step of [...first, ...second]) steps.set(step.id, step);
  return [...steps.values()];
}

function createRunKey(projectId: string, conversationId: string): string {
  return `${projectId}:${conversationId}`;
}

function createConversationTitle(question: string): string {
  const normalized = question.replace(/\s+/g, ' ').trim();
  return normalized.length > 28 ? `${normalized.slice(0, 28)}…` : normalized;
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
