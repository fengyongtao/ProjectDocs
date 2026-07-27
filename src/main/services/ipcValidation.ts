import type {
  AddLocalDirectoryInput,
  AddLocalDocumentInput,
  AgentChatMessage,
  AgentContextSelection,
  AskAgentInput,
  SendAgentConversationMessageInput
} from '../../shared/types';

/**
 * IPC 边界的运行时输入验证：渲染层可能被攻破或传入异常数据，
 * 主进程在处理涉及文件路径或智能体操作的请求前必须先校验参数形状。
 * 采用“解析即校验”风格：校验通过返回收窄后的类型，失败抛出统一错误。
 */

function invalidInput(label: string): Error {
  return new Error(`非法 IPC 参数：${label}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalidInput(`${label} 必须是非空字符串`);
  }
  return value;
}

function optionalString(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw invalidInput(`${label} 必须是字符串`);
  }
  return value;
}

function optionalStringArray(value: unknown, label: string): string[] | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw invalidInput(`${label} 必须是字符串数组`);
  }
  return value as string[];
}

export function parseInspectDroppedPathInput(value: unknown): string {
  const path = requireNonEmptyString(value, '拖拽路径').trim();
  if (path.includes('\u0000')) {
    throw invalidInput('拖拽路径包含非法字符');
  }
  return path;
}

export function parseAddLocalDirectoryInput(value: unknown): AddLocalDirectoryInput {
  if (!isRecord(value)) {
    throw invalidInput('添加本地目录参数必须是对象');
  }
  return {
    projectId: requireNonEmptyString(value.projectId, 'projectId'),
    directoryId: requireNonEmptyString(value.directoryId, 'directoryId'),
    sourceDirectoryPath: requireNonEmptyString(value.sourceDirectoryPath, 'sourceDirectoryPath')
  };
}

export function parseAddLocalDocumentInput(value: unknown): AddLocalDocumentInput {
  if (!isRecord(value)) {
    throw invalidInput('添加本地文档参数必须是对象');
  }
  return {
    projectId: requireNonEmptyString(value.projectId, 'projectId'),
    directoryId: requireNonEmptyString(value.directoryId, 'directoryId'),
    sourceFilePath: requireNonEmptyString(value.sourceFilePath, 'sourceFilePath'),
    title: optionalString(value.title, 'title'),
    tags: optionalStringArray(value.tags, 'tags'),
    note: optionalString(value.note, 'note')
  };
}

export function parseCreateProjectInput(
  workspacePath: unknown,
  name: unknown
): { workspacePath: string; name: string } {
  return {
    workspacePath: requireNonEmptyString(workspacePath, 'workspacePath'),
    name: requireNonEmptyString(name, '项目名称').trim()
  };
}

function parseAgentContextSelections(value: unknown): AgentContextSelection[] {
  if (!Array.isArray(value)) {
    throw invalidInput('contextSelections 必须是数组');
  }
  return value.map((item) => {
    if (!isRecord(item) || (item.kind !== 'directory' && item.kind !== 'document')) {
      throw invalidInput('contextSelections 元素必须包含合法的 kind');
    }
    return {
      kind: item.kind,
      id: requireNonEmptyString(item.id, 'contextSelections.id')
    };
  });
}

function parseAgentChatHistory(value: unknown): AgentChatMessage[] {
  if (!Array.isArray(value)) {
    throw invalidInput('history 必须是数组');
  }
  return value.map((item) => {
    if (!isRecord(item) || (item.role !== 'user' && item.role !== 'assistant')) {
      throw invalidInput('history 元素必须包含合法的 role');
    }
    if (typeof item.content !== 'string') {
      throw invalidInput('history 元素的 content 必须是字符串');
    }
    return { role: item.role, content: item.content };
  });
}

export function parseAskAgentInput(value: unknown): AskAgentInput {
  if (!isRecord(value)) {
    throw invalidInput('智能问答参数必须是对象');
  }
  return {
    projectId: requireNonEmptyString(value.projectId, 'projectId'),
    contextSelections: parseAgentContextSelections(value.contextSelections),
    question: requireNonEmptyString(value.question, 'question'),
    history: parseAgentChatHistory(value.history)
  };
}

export function parseSendAgentConversationMessageInput(value: unknown): SendAgentConversationMessageInput {
  if (!isRecord(value)) {
    throw invalidInput('会话消息参数必须是对象');
  }
  return {
    projectId: requireNonEmptyString(value.projectId, 'projectId'),
    conversationId: requireNonEmptyString(value.conversationId, 'conversationId'),
    question: requireNonEmptyString(value.question, 'question')
  };
}
