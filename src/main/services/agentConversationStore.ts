import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type {
  AgentContextSelection,
  AgentConversation,
  AgentConversationMessage,
  AgentConversationStatus,
  AgentConversationSummary,
  AgentMessageStatus,
  AgentRunStep,
  AgentRunStepKind,
  AgentRunStepStatus,
  AgentSource,
  AgentSourceReadStatus,
  CreateAgentConversationInput,
  DeleteAgentConversationInput,
  RenameAgentConversationInput
} from '../../shared/types';

export type AgentConversationStoreErrorCode =
  | 'invalid-id'
  | 'invalid-data'
  | 'corrupt-json'
  | 'not-found'
  | 'io-error';

export class AgentConversationStoreError extends Error {
  readonly code: AgentConversationStoreErrorCode;
  readonly filePath?: string;

  constructor(
    code: AgentConversationStoreErrorCode,
    message: string,
    options: { filePath?: string; cause?: unknown } = {}
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AgentConversationStoreError';
    this.code = code;
    this.filePath = options.filePath;
  }
}

const PROJECTS_DIRECTORY = 'projects';
const CONVERSATIONS_DIRECTORY = 'conversations';
const SAFE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const CONVERSATION_STATUSES = new Set<AgentConversationStatus>([
  'idle',
  'running',
  'failed',
  'cancelled',
  'interrupted'
]);
const MESSAGE_STATUSES = new Set<AgentMessageStatus>([
  'pending',
  'completed',
  'failed',
  'cancelled',
  'interrupted'
]);
const RUN_STEP_KINDS = new Set<AgentRunStepKind>(['search', 'read', 'answer']);
const RUN_STEP_STATUSES = new Set<AgentRunStepStatus>(['running', 'completed', 'failed']);
const SOURCE_READ_STATUSES = new Set<AgentSourceReadStatus>([
  'included',
  'metadata-only',
  'login-required',
  'unsupported',
  'timeout',
  'failed'
]);

export class AgentConversationStore {
  private readonly storageRoot: string;
  private readonly writeLocks: Map<string, Promise<void>> = new Map<string, Promise<void>>();

  constructor(storageRoot: string) {
    this.storageRoot = resolve(storageRoot);
  }

  async list(projectId: string): Promise<AgentConversationSummary[]> {
    const safeProjectId = requireSafeId(projectId, '项目 ID');
    const directoryPath = this.conversationsDirectoryPath(safeProjectId);
    let entries;
    try {
      entries = await readdir(directoryPath, { withFileTypes: true });
    } catch (error) {
      if (isNodeError(error, 'ENOENT')) {
        return [];
      }
      throw createIoError(`读取智能问答会话目录失败：${directoryPath}`, directoryPath, error);
    }

    const conversations: AgentConversation[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) {
        continue;
      }
      const filePath = join(directoryPath, entry.name);
      const conversationId = entry.name.slice(0, -'.json'.length);
      try {
        try {
          requireSafeId(conversationId, '会话 ID');
        } catch (error) {
          throw new AgentConversationStoreError(
            'invalid-data',
            `智能问答会话文件名无效：${filePath}`,
            { filePath, cause: error }
          );
        }
        conversations.push(await this.readConversation(safeProjectId, conversationId));
      } catch (error) {
        if (isInvalidConversationFileError(error)) {
          warnInvalidConversationFile(filePath, error);
          continue;
        }
        throw error;
      }
    }

    return conversations
      .sort(compareConversationsByUpdatedAt)
      .map(toConversationSummary);
  }

  async create(input: CreateAgentConversationInput): Promise<AgentConversation> {
    const projectId = requireSafeId(input.projectId, '项目 ID');
    const contextSelections = sanitizeContextSelections(input.contextSelections);
    const timestamp = new Date().toISOString();
    const conversation: AgentConversation = {
      id: randomUUID(),
      projectId,
      title: '新对话',
      contextSelections,
      status: 'idle',
      messageCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      messages: []
    };

    return this.withWriteLock(projectId, conversation.id, async () => {
      const filePath = this.conversationFilePath(projectId, conversation.id);
      if (await pathExists(filePath)) {
        throw new AgentConversationStoreError('invalid-data', `智能问答会话 ID 已存在：${conversation.id}`, {
          filePath
        });
      }
      await writeConversationAtomically(filePath, conversation);
      return cloneConversation(conversation);
    });
  }

  async get(projectId: string, conversationId: string): Promise<AgentConversation> {
    const safeProjectId = requireSafeId(projectId, '项目 ID');
    const safeConversationId = requireSafeId(conversationId, '会话 ID');
    return cloneConversation(await this.readConversation(safeProjectId, safeConversationId));
  }

  async save(conversation: AgentConversation): Promise<AgentConversation> {
    const normalized = normalizeConversation(conversation, '待保存的智能问答会话');
    const projectId = requireSafeId(normalized.projectId, '项目 ID');
    const conversationId = requireSafeId(normalized.id, '会话 ID');
    if (normalized.projectId !== projectId) {
      throw new AgentConversationStoreError('invalid-data', '会话所属项目与存储路径不一致');
    }

    return this.withWriteLock(projectId, conversationId, async () => {
      const filePath = this.conversationFilePath(projectId, conversationId);
      await writeConversationAtomically(filePath, normalized);
      return cloneConversation(normalized);
    });
  }

  async rename(input: RenameAgentConversationInput): Promise<AgentConversation> {
    const projectId = requireSafeId(input.projectId, '项目 ID');
    const conversationId = requireSafeId(input.conversationId, '会话 ID');
    const title = requireNonEmptyString(input.title, '会话标题');

    return this.withWriteLock(projectId, conversationId, async () => {
      const conversation = await this.readConversation(projectId, conversationId);
      const renamedConversation: AgentConversation = {
        ...conversation,
        title,
        updatedAt: new Date().toISOString()
      };
      await writeConversationAtomically(
        this.conversationFilePath(projectId, conversationId),
        renamedConversation
      );
      return cloneConversation(renamedConversation);
    });
  }

  async delete(input: DeleteAgentConversationInput): Promise<void> {
    const projectId = requireSafeId(input.projectId, '项目 ID');
    const conversationId = requireSafeId(input.conversationId, '会话 ID');

    await this.withWriteLock(projectId, conversationId, async () => {
      const filePath = this.conversationFilePath(projectId, conversationId);
      try {
        await rm(filePath);
      } catch (error) {
        if (isNodeError(error, 'ENOENT')) {
          throw new AgentConversationStoreError('not-found', `无法找到智能问答会话：${conversationId}`, {
            filePath,
            cause: error
          });
        }
        throw createIoError(`删除智能问答会话失败：${filePath}`, filePath, error);
      }
    });
  }

  /**
   * Removes the message identified by `messageId` and every message after it, then
   * resets the conversation to an idle state. Used by "edit and resend" so a reissued
   * question rebuilds the trailing turn instead of appending duplicates.
   */
  async truncateFromMessage(input: {
    projectId: string;
    conversationId: string;
    messageId: string;
  }): Promise<AgentConversation> {
    const projectId = requireSafeId(input.projectId, '项目 ID');
    const conversationId = requireSafeId(input.conversationId, '会话 ID');
    const messageId = requireNonEmptyString(input.messageId, '消息 ID');

    return this.withWriteLock(projectId, conversationId, async () => {
      const conversation = await this.readConversation(projectId, conversationId);
      const index = conversation.messages.findIndex((message) => message.id === messageId);
      if (index < 0) {
        throw new AgentConversationStoreError('not-found', `无法找到要截断的会话消息：${messageId}`);
      }
      const messages = conversation.messages.slice(0, index);
      const truncated: AgentConversation = {
        ...conversation,
        status: 'idle',
        messages,
        messageCount: messages.length,
        updatedAt: new Date().toISOString()
      };
      delete truncated.lastError;
      await writeConversationAtomically(this.conversationFilePath(projectId, conversationId), truncated);
      return cloneConversation(truncated);
    });
  }

  private async readConversation(projectId: string, conversationId: string): Promise<AgentConversation> {
    const filePath = this.conversationFilePath(projectId, conversationId);
    let serialized: string;
    try {
      serialized = await readFile(filePath, 'utf-8');
    } catch (error) {
      if (isNodeError(error, 'ENOENT')) {
        throw new AgentConversationStoreError('not-found', `无法找到智能问答会话：${conversationId}`, {
          filePath,
          cause: error
        });
      }
      throw createIoError(`读取智能问答会话失败：${filePath}`, filePath, error);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized);
    } catch (error) {
      throw new AgentConversationStoreError('corrupt-json', `智能问答会话 JSON 已损坏：${filePath}`, {
        filePath,
        cause: error
      });
    }

    let conversation: AgentConversation;
    try {
      conversation = normalizeConversation(parsed, `智能问答会话文件 ${filePath}`);
    } catch (error) {
      if (error instanceof AgentConversationStoreError) {
        if (error.filePath) {
          throw error;
        }
        throw new AgentConversationStoreError(
          error.code,
          `智能问答会话数据无效：${filePath}：${error.message}`,
          { filePath, cause: error }
        );
      }
      throw new AgentConversationStoreError('invalid-data', `智能问答会话数据无效：${filePath}`, {
        filePath,
        cause: error
      });
    }

    if (conversation.projectId !== projectId || conversation.id !== conversationId) {
      throw new AgentConversationStoreError(
        'invalid-data',
        `智能问答会话标识与存储路径不一致：${filePath}`,
        { filePath }
      );
    }
    return conversation;
  }

  private conversationsDirectoryPath(projectId: string): string {
    return join(this.storageRoot, PROJECTS_DIRECTORY, projectId, CONVERSATIONS_DIRECTORY);
  }

  private conversationFilePath(projectId: string, conversationId: string): string {
    return join(this.conversationsDirectoryPath(projectId), `${conversationId}.json`);
  }

  private async withWriteLock<T>(projectId: string, conversationId: string, action: () => Promise<T>): Promise<T> {
    const lockKey = `${projectId}:${conversationId}`;
    const previous = this.writeLocks.get(lockKey) ?? Promise.resolve();
    let releaseLock: () => void = () => undefined;
    const currentLock = new Promise<void>((resolveLock) => {
      releaseLock = resolveLock;
    });
    const queuedLock = previous.catch(() => undefined).then(() => currentLock);
    this.writeLocks.set(lockKey, queuedLock);

    await previous.catch(() => undefined);
    try {
      return await action();
    } finally {
      releaseLock();
      if (this.writeLocks.get(lockKey) === queuedLock) {
        this.writeLocks.delete(lockKey);
      }
    }
  }
}

async function writeConversationAtomically(filePath: string, conversation: AgentConversation): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const temporaryPath = join(dirname(filePath), `.${basename(filePath)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporaryPath, `${JSON.stringify(conversation, null, 2)}\n`, {
      encoding: 'utf-8',
      flag: 'wx'
    });
    await rename(temporaryPath, filePath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw createIoError(`保存智能问答会话失败：${filePath}`, filePath, error);
  }
}

function normalizeConversation(value: unknown, label: string): AgentConversation {
  const record = requireRecord(value, label);
  const id = requireSafeId(record.id, '会话 ID');
  const projectId = requireSafeId(record.projectId, '项目 ID');
  const title = requireNonEmptyString(record.title, '会话标题');
  const contextSelections = sanitizeContextSelections(record.contextSelections);
  const status = requireEnumValue(record.status, CONVERSATION_STATUSES, '会话状态');
  const createdAt = requireTimestamp(record.createdAt, '会话创建时间');
  const updatedAt = requireTimestamp(record.updatedAt, '会话更新时间');
  if (!Array.isArray(record.messages)) {
    throw new Error(`${label}的消息必须是数组`);
  }
  const messages = record.messages.map((message, index) => normalizeMessage(message, index));
  const lastError = optionalString(record.lastError, '最近错误');

  return {
    id,
    projectId,
    title,
    contextSelections,
    status,
    messageCount: messages.length,
    createdAt,
    updatedAt,
    messages,
    ...(lastError === undefined ? {} : { lastError })
  };
}

function normalizeMessage(value: unknown, index: number): AgentConversationMessage {
  const record = requireRecord(value, `第 ${index + 1} 条会话消息`);
  const role = requireEnumValue(record.role, new Set(['user', 'assistant'] as const), '消息角色');
  const sources = optionalArray(record.sources, (source, sourceIndex) => normalizeSource(source, sourceIndex), '消息来源');
  const steps = optionalArray(record.steps, (step, stepIndex) => normalizeRunStep(step, stepIndex), '运行步骤');
  const truncated = optionalBoolean(record.truncated, '截断状态');
  const omittedDocumentCount = optionalNonNegativeInteger(record.omittedDocumentCount, '遗漏文档数量');
  const error = optionalString(record.error, '消息错误');

  return {
    id: requireNonEmptyString(record.id, '消息 ID'),
    role,
    content: requireString(record.content, '消息内容'),
    createdAt: requireTimestamp(record.createdAt, '消息创建时间'),
    status: requireEnumValue(record.status, MESSAGE_STATUSES, '消息状态'),
    ...(sources === undefined ? {} : { sources }),
    ...(truncated === undefined ? {} : { truncated }),
    ...(omittedDocumentCount === undefined ? {} : { omittedDocumentCount }),
    ...(steps === undefined ? {} : { steps }),
    ...(error === undefined ? {} : { error })
  };
}

function normalizeSource(value: unknown, index: number): AgentSource {
  const record = requireRecord(value, `第 ${index + 1} 个消息来源`);
  const url = optionalString(record.url, '来源 URL');
  const reason = optionalString(record.reason, '来源降级原因');
  return {
    documentId: requireNonEmptyString(record.documentId, '来源文档 ID'),
    title: requireNonEmptyString(record.title, '来源标题'),
    projectRelativePath: requireString(record.projectRelativePath, '来源项目相对路径'),
    ...(url === undefined ? {} : { url }),
    sourceType: requireEnumValue(record.sourceType, new Set(['local', 'remote', 'online'] as const), '来源类型'),
    readStatus: requireEnumValue(record.readStatus, SOURCE_READ_STATUSES, '来源读取状态'),
    contentIncluded: requireBoolean(record.contentIncluded, '来源正文纳入状态'),
    ...(reason === undefined ? {} : { reason })
  };
}

function normalizeRunStep(value: unknown, index: number): AgentRunStep {
  const record = requireRecord(value, `第 ${index + 1} 个运行步骤`);
  const detail = optionalString(record.detail, '运行步骤详情');
  const completedAt = record.completedAt === undefined
    ? undefined
    : requireTimestamp(record.completedAt, '运行步骤完成时间');
  return {
    id: requireNonEmptyString(record.id, '运行步骤 ID'),
    kind: requireEnumValue(record.kind, RUN_STEP_KINDS, '运行步骤类型'),
    title: requireNonEmptyString(record.title, '运行步骤标题'),
    ...(detail === undefined ? {} : { detail }),
    status: requireEnumValue(record.status, RUN_STEP_STATUSES, '运行步骤状态'),
    createdAt: requireTimestamp(record.createdAt, '运行步骤创建时间'),
    ...(completedAt === undefined ? {} : { completedAt })
  };
}

function sanitizeContextSelections(value: unknown): AgentContextSelection[] {
  if (!Array.isArray(value)) {
    throw new AgentConversationStoreError('invalid-data', '智能问答上下文必须是数组');
  }
  const selections = value.map((selection, index) => {
    const record = requireRecord(selection, `第 ${index + 1} 个上下文条目`);
    return {
      kind: requireEnumValue(record.kind, new Set(['directory', 'document'] as const), '上下文类型'),
      id: requireNonEmptyString(record.id, '上下文 ID')
    };
  });
  const uniqueSelections = new Map<string, AgentContextSelection>();
  for (const selection of selections) {
    uniqueSelections.set(`${selection.kind}:${selection.id}`, selection);
  }
  return [...uniqueSelections.values()].sort((left, right) =>
    `${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`)
  );
}

function toConversationSummary(conversation: AgentConversation): AgentConversationSummary {
  const lastMessagePreview = createLastMessagePreview(conversation.messages.at(-1)?.content);
  return {
    id: conversation.id,
    projectId: conversation.projectId,
    title: conversation.title,
    contextSelections: conversation.contextSelections.map((selection) => ({ ...selection })),
    status: conversation.status,
    messageCount: conversation.messages.length,
    ...(lastMessagePreview === undefined ? {} : { lastMessagePreview }),
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt
  };
}

function createLastMessagePreview(content: string | undefined): string | undefined {
  const normalizedContent = content?.replace(/\s+/g, ' ').trim();
  return normalizedContent ? normalizedContent.slice(0, 80) : undefined;
}

function cloneConversation(conversation: AgentConversation): AgentConversation {
  return structuredClone(conversation);
}

function compareConversationsByUpdatedAt(left: AgentConversation, right: AgentConversation): number {
  const timeDifference = Date.parse(right.updatedAt) - Date.parse(left.updatedAt);
  return timeDifference || left.id.localeCompare(right.id);
}

function requireSafeId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SAFE_ID_PATTERN.test(value)) {
    throw new AgentConversationStoreError('invalid-id', `${label}格式无效`);
  }
  return value;
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}格式无效`);
  }
  return value as Record<string, unknown>;
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label}必须是字符串`);
  }
  return value;
}

function requireNonEmptyString(value: unknown, label: string): string {
  const text = requireString(value, label).trim();
  if (!text) {
    throw new AgentConversationStoreError('invalid-data', `${label}不能为空`);
  }
  return text;
}

function optionalString(value: unknown, label: string): string | undefined {
  return value === undefined ? undefined : requireString(value, label);
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`${label}必须是布尔值`);
  }
  return value;
}

function optionalBoolean(value: unknown, label: string): boolean | undefined {
  return value === undefined ? undefined : requireBoolean(value, label);
}

function optionalNonNegativeInteger(value: unknown, label: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Number.isInteger(value) || Number(value) < 0) {
    throw new Error(`${label}必须是非负整数`);
  }
  return Number(value);
}

function requireTimestamp(value: unknown, label: string): string {
  const timestamp = requireString(value, label);
  if (Number.isNaN(Date.parse(timestamp))) {
    throw new Error(`${label}格式无效`);
  }
  return timestamp;
}

function requireEnumValue<T extends string>(value: unknown, allowedValues: Set<T>, label: string): T {
  if (typeof value !== 'string' || !allowedValues.has(value as T)) {
    throw new Error(`${label}无效`);
  }
  return value as T;
}

function optionalArray<T>(
  value: unknown,
  normalize: (item: unknown, index: number) => T,
  label: string
): T[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new Error(`${label}必须是数组`);
  }
  return value.map(normalize);
}

function createIoError(message: string, filePath: string, cause: unknown): AgentConversationStoreError {
  return new AgentConversationStoreError('io-error', message, { filePath, cause });
}

function isInvalidConversationFileError(error: unknown): error is AgentConversationStoreError {
  return error instanceof AgentConversationStoreError
    && (error.code === 'corrupt-json' || error.code === 'invalid-data' || error.code === 'invalid-id');
}

function warnInvalidConversationFile(filePath: string, error: AgentConversationStoreError): void {
  console.warn(
    `[AgentConversationStore] Skipped invalid conversation file: filePath=${filePath}; errorType=${error.code}; message=${error.message}`
  );
}

function isNodeError(error: unknown, code: string): error is NodeJS.ErrnoException {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === code;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if (isNodeError(error, 'ENOENT')) {
      return false;
    }
    throw createIoError(`检查智能问答会话文件失败：${path}`, path, error);
  }
}
