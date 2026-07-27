import type {
  AgentAnswer,
  AgentChatMessage,
  AgentContextSelection,
  AgentRunStep,
  AskAgentInput,
  DocumentItem,
  ProjectDetails,
  TreeNode
} from '../../shared/types';
import {
  completeAgentModelTurn,
  type AgentModelConfig,
  type AgentModelMessage,
  type AgentModelToolCall
} from './agentModelClient';
import {
  AgentToolExecutor,
  type AgentToolRuntimeDependencies
} from './agentToolExecutor';
import {
  DOCUMENT_QUERY_AGENT_SYSTEM_PROMPT,
  DOCUMENT_QUERY_AGENT_TOOLS
} from './agentPrompt';

export {
  MAX_AGENT_CONTEXT_CHARACTERS,
  MAX_AGENT_DOCUMENT_CHARACTERS,
  MAX_AGENT_ONLINE_CONCURRENCY,
  MAX_AGENT_ONLINE_DOCUMENTS
} from './agentToolExecutor';
export type { AgentOnlineDocumentReadResult } from './agentToolExecutor';

export const MAX_AGENT_MODEL_ROUNDS = 8;
export const MAX_AGENT_TOOL_CALLS = 16;
export const MAX_AGENT_QUESTION_CHARACTERS = 8_000;
const MAX_HISTORY_MESSAGES = 12;
const MAX_FINAL_WITHOUT_TOOL_ATTEMPTS = 2;

export interface AgentRuntimeDependencies extends AgentToolRuntimeDependencies {
  signal?: AbortSignal;
  onStep?: (step: AgentRunStep) => void | Promise<void>;
  onToken?: (delta: string) => void;
}

export async function askProjectAgent(
  details: ProjectDetails,
  input: AskAgentInput,
  config: AgentModelConfig,
  dependencies: AgentRuntimeDependencies = {}
): Promise<AgentAnswer> {
  const question = input.question.trim();
  if (!question) {
    throw new Error('问题不能为空');
  }
  if (question.length > MAX_AGENT_QUESTION_CHARACTERS) {
    throw new Error(`问题不能超过 ${MAX_AGENT_QUESTION_CHARACTERS.toLocaleString('en-US')} 个字符`);
  }
  throwIfAborted(dependencies.signal);

  const selectedDocuments = selectAgentContextDocuments(details, input.contextSelections);
  const toolExecutor = new AgentToolExecutor(
    details,
    selectedDocuments,
    dependencies,
    dependencies.signal
  );
  const messages = createInitialMessages(input.history, question, selectedDocuments.length);
  const steps = new Map<string, AgentRunStep>();
  let totalToolCalls = 0;
  let successfulToolCalls = 0;
  let metadataEvidenceToolCalls = 0;
  let contentEvidenceToolCalls = 0;
  let finalWithoutToolAttempts = 0;
  let finalWithoutEvidenceAttempts = 0;

  for (let round = 0; round < MAX_AGENT_MODEL_ROUNDS; round += 1) {
    throwIfAborted(dependencies.signal);
    const turn = await completeAgentModelTurn(
      config,
      messages,
      DOCUMENT_QUERY_AGENT_TOOLS,
      dependencies.signal,
      dependencies.onToken
    );
    throwIfAborted(dependencies.signal);
    messages.push(turn.assistantMessage);

    if (turn.toolCalls.length > 0) {
      if (totalToolCalls + turn.toolCalls.length > MAX_AGENT_TOOL_CALLS) {
        throw new Error(`智能体工具调用超过上限（${MAX_AGENT_TOOL_CALLS} 次）`);
      }
      totalToolCalls += turn.toolCalls.length;
      for (const call of turn.toolCalls) {
        throwIfAborted(dependencies.signal);
        const result = await executeToolCall(call, toolExecutor, dependencies, steps);
        throwIfAborted(dependencies.signal);
        if (result.successful) successfulToolCalls += 1;
        if (result.evidenceType === 'metadata') metadataEvidenceToolCalls += 1;
        if (result.evidenceType === 'content') contentEvidenceToolCalls += 1;
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: result.content
        });
      }
      continue;
    }

    if (successfulToolCalls === 0) {
      finalWithoutToolAttempts += 1;
      if (finalWithoutToolAttempts >= MAX_FINAL_WITHOUT_TOOL_ATTEMPTS) {
        throw new Error('模型连续未调用文档查询工具，无法完成智能体问答');
      }
      messages.push({
        role: 'user',
        content: '你尚未执行任何有效的文档查询工具。请先使用列表、搜索或读取工具获取项目证据，再回答原问题。'
      });
      continue;
    }

    const requiresBodyEvidence = requiresDocumentBodyEvidence(question);
    const hasRequiredEvidence = contentEvidenceToolCalls > 0
      || (!requiresBodyEvidence && metadataEvidenceToolCalls > 0);
    if (!hasRequiredEvidence) {
      const sources = toolExecutor.getSources();
      if (sources.length > 0) {
        const answerStep = createRunningStep('agent-answer', 'answer', '正在整理文档证据并生成回答');
        await updateStep(answerStep, steps, dependencies);
        await updateStep(completeStep(answerStep, '没有取得足以回答问题的文档证据'), steps, dependencies);
        return {
          content: requiresBodyEvidence
            ? '未读取到可用于回答此问题的文档正文，因此无法基于项目内容确认。请查看来源状态：如提示“需要登录”，请点击该来源在内置浏览器中打开并登录后重试。'
            : '未取得可用于回答此问题的文档元数据或正文，因此无法基于项目内容确认。请调整关键词或上下文后重试。',
          sources,
          truncated: toolExecutor.isTruncated(),
          omittedDocumentCount: toolExecutor.getOmittedDocumentCount(),
          steps: [...steps.values()]
        };
      }
      finalWithoutEvidenceAttempts += 1;
      if (finalWithoutEvidenceAttempts >= MAX_FINAL_WITHOUT_TOOL_ATTEMPTS) {
        throw new Error('文档查询工具未取得可用证据，无法基于项目内容回答');
      }
      messages.push({
        role: 'user',
        content: requiresBodyEvidence
          ? '刚才的工具没有取得正文证据。请调整检索词或读取其他允许的文档；若仍无证据，请明确说明无法确认。'
          : '刚才的工具没有取得可用元数据。请调整检索词或查看上下文文档列表；若仍无证据，请明确说明无法确认。'
      });
      continue;
    }

    const answerStep = createRunningStep('agent-answer', 'answer', '正在整理文档证据并生成回答');
    await updateStep(answerStep, steps, dependencies);
    throwIfAborted(dependencies.signal);
    const completedAnswerStep = completeStep(answerStep, `已使用 ${toolExecutor.getSources().length} 个实际来源`);
    await updateStep(completedAnswerStep, steps, dependencies);
    throwIfAborted(dependencies.signal);
    return {
      content: turn.content,
      sources: toolExecutor.getSources(),
      truncated: toolExecutor.isTruncated(),
      omittedDocumentCount: toolExecutor.getOmittedDocumentCount(),
      steps: [...steps.values()]
    };
  }

  throw new Error(`智能体达到最大推理轮次（${MAX_AGENT_MODEL_ROUNDS} 轮），仍未生成最终回答`);
}

export function selectAgentContextDocuments(
  details: ProjectDetails,
  selections: AgentContextSelection[]
): DocumentItem[] {
  if (selections.length === 0) {
    return [...details.documents];
  }

  const documentIds = new Set<string>();
  for (const selection of selections) {
    if (selection.kind === 'document') {
      const document = details.documents.find((candidate) => candidate.id === selection.id);
      if (!document) {
        throw new Error(`无法找到上下文文档：${selection.id}`);
      }
      documentIds.add(document.id);
      continue;
    }

    const directory = details.treeNodes.find((candidate) => candidate.id === selection.id);
    if (!directory) {
      throw new Error(`无法找到上下文目录：${selection.id}`);
    }
    const directoryIds = collectDescendantDirectoryIds(details.treeNodes, directory);
    for (const document of details.documents) {
      if (directoryIds.has(document.directoryId)) {
        documentIds.add(document.id);
      }
    }
  }

  return details.documents.filter((document) => documentIds.has(document.id));
}

async function executeToolCall(
  call: AgentModelToolCall,
  executor: AgentToolExecutor,
  dependencies: AgentRuntimeDependencies,
  steps: Map<string, AgentRunStep>
): Promise<{ content: string; successful: boolean; evidenceType: 'none' | 'metadata' | 'content' }> {
  const runningStep = createRunningStep(
    `tool-${call.id}`,
    toolStepKind(call.name),
    toolStepTitle(call.name)
  );
  await updateStep(runningStep, steps, dependencies);
  try {
    const result = await executor.execute(call);
    await updateStep(completeStep(runningStep), steps, dependencies);
    return result;
  } catch (error) {
    if (dependencies.signal?.aborted) {
      throw new Error('智能问答已取消');
    }
    const message = toErrorMessage(error);
    await updateStep(failStep(runningStep, message), steps, dependencies);
    return {
      content: JSON.stringify({ ok: false, error: message }),
      successful: false,
      evidenceType: 'none'
    };
  }
}

function createInitialMessages(
  history: AgentChatMessage[],
  question: string,
  allowedDocumentCount: number
): AgentModelMessage[] {
  return [
    { role: 'system', content: DOCUMENT_QUERY_AGENT_SYSTEM_PROMPT },
    {
      role: 'system',
      content: [
        `本次上下文允许查询 ${allowedDocumentCount} 个已登记文档。`,
        '当前消息没有附带任何文档正文；必须通过只读工具按需获取。'
      ].join('\n')
    },
    ...history.slice(-MAX_HISTORY_MESSAGES).map((message): AgentModelMessage => ({
      role: message.role,
      content: message.content
    })),
    { role: 'user', content: question }
  ];
}

function collectDescendantDirectoryIds(nodes: TreeNode[], root: TreeNode): Set<string> {
  const result = new Set<string>([root.id]);
  const pending = [root.id];
  while (pending.length > 0) {
    const parentId = pending.shift();
    for (const node of nodes) {
      if (node.parentId === parentId && !result.has(node.id)) {
        result.add(node.id);
        pending.push(node.id);
      }
    }
  }
  return result;
}

function createRunningStep(
  id: string,
  kind: AgentRunStep['kind'],
  title: string
): AgentRunStep {
  return {
    id,
    kind,
    title,
    status: 'running',
    createdAt: new Date().toISOString()
  };
}

function completeStep(step: AgentRunStep, detail?: string): AgentRunStep {
  return {
    ...step,
    detail,
    status: 'completed',
    completedAt: new Date().toISOString()
  };
}

function failStep(step: AgentRunStep, detail: string): AgentRunStep {
  return {
    ...step,
    detail,
    status: 'failed',
    completedAt: new Date().toISOString()
  };
}

async function updateStep(
  step: AgentRunStep,
  steps: Map<string, AgentRunStep>,
  dependencies: AgentRuntimeDependencies
): Promise<void> {
  steps.set(step.id, step);
  await dependencies.onStep?.({ ...step });
  throwIfAborted(dependencies.signal);
}

function toolStepKind(name: string): AgentRunStep['kind'] {
  return name === 'read_document' ? 'read' : 'search';
}

function toolStepTitle(name: string): string {
  return {
    list_context_documents: '正在查看上下文文档',
    search_documents: '正在搜索文档元数据',
    search_document_content: '正在搜索文档正文',
    read_document: '正在读取文档正文'
  }[name] ?? `正在执行只读工具：${name}`;
}

function requiresDocumentBodyEvidence(question: string): boolean {
  return !/(?:有哪些|列出|清单|目录|文件名|标题|路径|数量|来源|状态|登录|超时|能否读取|是否可读)/u.test(question);
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('智能问答已取消');
  }
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
