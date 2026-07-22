export interface AgentModelConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}

export type AgentToolName =
  | 'list_context_documents'
  | 'search_documents'
  | 'search_document_content'
  | 'read_document';

export interface AgentModelToolCall {
  id: string;
  name: string;
  argumentsJson: string;
}

export interface AgentModelToolDefinition {
  type: 'function';
  function: {
    name: AgentToolName;
    description: string;
    parameters: Record<string, unknown>;
  };
}

interface AgentModelAssistantToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type AgentModelMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: AgentModelAssistantToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface AgentModelTurn {
  assistantMessage: Extract<AgentModelMessage, { role: 'assistant' }>;
  content: string;
  toolCalls: AgentModelToolCall[];
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  error?: { message?: string };
}

const REQUEST_TIMEOUT_MS = 60_000;
export const MAX_AGENT_MODEL_RESPONSE_BYTES = 2_000_000;

export async function completeAgentModelTurn(
  config: AgentModelConfig,
  messages: AgentModelMessage[],
  tools: AgentModelToolDefinition[],
  signal?: AbortSignal
): Promise<AgentModelTurn> {
  throwIfAborted(signal);
  const requestSignal = createRequestSignal(signal, REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.1
      }),
      signal: requestSignal.signal
    });
    const payload = await readResponsePayload(response, requestSignal.signal);
    if (!response.ok) {
      throw new Error(`大模型 API 返回 ${response.status}：${payload.error?.message ?? response.statusText}`);
    }

    const message = payload.choices?.[0]?.message;
    if (!message) {
      throw new Error('大模型 API 未返回有效消息');
    }
    const toolCalls = (message.tool_calls ?? []).map((call, index) => {
      const id = call.id?.trim();
      const name = call.function?.name?.trim();
      if (!id || call.type !== 'function' || !name || typeof call.function?.arguments !== 'string') {
        throw new Error(`大模型 API 返回了无效的工具调用（序号 ${index + 1}）`);
      }
      return { id, name, argumentsJson: call.function.arguments };
    });
    const content = typeof message.content === 'string' ? message.content.trim() : '';
    if (toolCalls.length === 0 && !content) {
      throw new Error('大模型 API 未返回回答或工具调用');
    }

    const assistantToolCalls = toolCalls.map((call): AgentModelAssistantToolCall => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.argumentsJson }
    }));
    return {
      assistantMessage: {
        role: 'assistant',
        content: content || null,
        ...(assistantToolCalls.length > 0 ? { tool_calls: assistantToolCalls } : {})
      },
      content,
      toolCalls
    };
  } catch (error) {
    if (signal?.aborted) {
      throw new Error('智能问答已取消');
    }
    if (requestSignal.signal.aborted) {
      throw new Error('调用大模型失败：请求超过 60 秒');
    }
    if (isAgentModelResponseError(error)) {
      throw error;
    }
    throw new Error(`调用大模型失败：${toErrorMessage(error)}`);
  } finally {
    requestSignal.dispose();
  }
}

async function readResponsePayload(response: Response, signal: AbortSignal): Promise<ChatCompletionResponse> {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_AGENT_MODEL_RESPONSE_BYTES) {
    throw new Error(`大模型 API 响应超过 ${MAX_AGENT_MODEL_RESPONSE_BYTES} 字节上限`);
  }
  const responseText = await readLimitedResponseText(response, signal);
  try {
    return JSON.parse(responseText) as ChatCompletionResponse;
  } catch {
    throw new Error('大模型 API 返回了无法解析的响应');
  }
}

async function readLimitedResponseText(response: Response, signal: AbortSignal): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let responseText = '';
  let fullyRead = false;
  try {
    while (true) {
      const chunk = await readResponseChunk(reader, signal);
      if (chunk.done) {
        fullyRead = true;
        break;
      }
      totalBytes += chunk.value.byteLength;
      if (totalBytes > MAX_AGENT_MODEL_RESPONSE_BYTES) {
        throw new Error(`大模型 API 响应超过 ${MAX_AGENT_MODEL_RESPONSE_BYTES} 字节上限`);
      }
      responseText += decoder.decode(chunk.value, { stream: true });
    }
    return responseText + decoder.decode();
  } finally {
    if (!fullyRead) {
      await reader.cancel(signal.reason).catch(() => undefined);
    }
    reader.releaseLock();
  }
}

function readResponseChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal
): Promise<ReadableStreamReadResult<Uint8Array>> {
  throwIfAborted(signal);
  return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
    const abort = (): void => reject(signal.reason ?? new Error('request aborted'));
    signal.addEventListener('abort', abort, { once: true });
    reader.read().then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function createRequestSignal(
  parentSignal: AbortSignal | undefined,
  timeoutMs: number
): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const abortFromParent = (): void => controller.abort(parentSignal?.reason);
  if (parentSignal?.aborted) {
    abortFromParent();
  } else {
    parentSignal?.addEventListener('abort', abortFromParent, { once: true });
  }
  const timeout = setTimeout(() => controller.abort(new Error('request timeout')), timeoutMs);
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeout);
      parentSignal?.removeEventListener('abort', abortFromParent);
    }
  };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('智能问答已取消');
  }
}

function isAgentModelResponseError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('大模型 API');
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
