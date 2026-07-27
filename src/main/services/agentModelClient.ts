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

interface StreamChunk {
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
}

const REQUEST_TIMEOUT_MS = 60_000;
export const MAX_AGENT_MODEL_RESPONSE_BYTES = 2_000_000;

export async function completeAgentModelTurn(
  config: AgentModelConfig,
  messages: AgentModelMessage[],
  tools: AgentModelToolDefinition[],
  signal?: AbortSignal,
  onToken?: (delta: string) => void
): Promise<AgentModelTurn> {
  if (onToken) {
    return completeStreamingAgentModelTurn(config, messages, tools, signal, onToken);
  }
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

    return buildAgentModelTurn(content, toolCalls);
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

function buildAgentModelTurn(content: string, toolCalls: AgentModelToolCall[]): AgentModelTurn {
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
}

interface StreamingToolCallAccumulator {
  id: string;
  name: string;
  arguments: string;
}

/**
 * Streams a single model turn over SSE, forwarding answer-content deltas through
 * `onToken` so the renderer can render Qoder-style incremental output. Tool-call
 * turns accumulate their arguments across chunks and are validated identically to
 * the non-streaming path once the stream ends.
 */
async function completeStreamingAgentModelTurn(
  config: AgentModelConfig,
  messages: AgentModelMessage[],
  tools: AgentModelToolDefinition[],
  signal: AbortSignal | undefined,
  onToken: (delta: string) => void
): Promise<AgentModelTurn> {
  throwIfAborted(signal);
  const requestSignal = createRequestSignal(signal, REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream'
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.1,
        stream: true
      }),
      signal: requestSignal.signal
    });
    if (!response.ok) {
      const errorText = await readLimitedResponseText(response, requestSignal.signal);
      throw new Error(`大模型 API 返回 ${response.status}：${parseStreamErrorMessage(errorText) ?? response.statusText}`);
    }

    const accumulated = await consumeChatCompletionStream(response, requestSignal.signal, onToken);
    const toolCalls = accumulated.toolCalls.map((call, index) => {
      const id = call.id.trim();
      const name = call.name.trim();
      if (!id || !name) {
        throw new Error(`大模型 API 返回了无效的工具调用（序号 ${index + 1}）`);
      }
      return { id, name, argumentsJson: call.arguments };
    });
    const content = accumulated.content.trim();
    if (toolCalls.length === 0 && !content) {
      throw new Error('大模型 API 未返回回答或工具调用');
    }
    return buildAgentModelTurn(content, toolCalls);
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

async function consumeChatCompletionStream(
  response: Response,
  signal: AbortSignal,
  onToken: (delta: string) => void
): Promise<{ content: string; toolCalls: StreamingToolCallAccumulator[] }> {
  if (!response.body) {
    return { content: '', toolCalls: [] };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const toolCalls: StreamingToolCallAccumulator[] = [];
  let content = '';
  let buffer = '';
  let totalBytes = 0;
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
      buffer += decoder.decode(chunk.value, { stream: true });
      let boundary = buffer.indexOf('\n');
      while (boundary >= 0) {
        const line = buffer.slice(0, boundary).trim();
        buffer = buffer.slice(boundary + 1);
        if (applyStreamLine(line, toolCalls, onToken, (delta) => { content += delta; })) {
          return { content, toolCalls };
        }
        boundary = buffer.indexOf('\n');
      }
    }
    const trailing = buffer.trim();
    if (trailing) {
      applyStreamLine(trailing, toolCalls, onToken, (delta) => { content += delta; });
    }
    return { content, toolCalls };
  } finally {
    if (!fullyRead) {
      await reader.cancel(signal.reason).catch(() => undefined);
    }
    reader.releaseLock();
  }
}

/**
 * Parses one SSE line. Returns true when the terminal `[DONE]` marker is seen.
 */
function applyStreamLine(
  line: string,
  toolCalls: StreamingToolCallAccumulator[],
  onToken: (delta: string) => void,
  appendContent: (delta: string) => void
): boolean {
  if (!line.startsWith('data:')) {
    return false;
  }
  const data = line.slice('data:'.length).trim();
  if (!data) {
    return false;
  }
  if (data === '[DONE]') {
    return true;
  }
  let parsed: StreamChunk;
  try {
    parsed = JSON.parse(data) as StreamChunk;
  } catch {
    return false;
  }
  const delta = parsed.choices?.[0]?.delta;
  if (!delta) {
    return false;
  }
  if (typeof delta.content === 'string' && delta.content) {
    appendContent(delta.content);
    onToken(delta.content);
  }
  for (const toolDelta of delta.tool_calls ?? []) {
    const slot = Number.isInteger(toolDelta.index) ? (toolDelta.index as number) : toolCalls.length;
    const existing = toolCalls[slot] ?? { id: '', name: '', arguments: '' };
    toolCalls[slot] = {
      id: existing.id || (toolDelta.id ?? ''),
      name: existing.name || (toolDelta.function?.name ?? ''),
      arguments: existing.arguments + (toolDelta.function?.arguments ?? '')
    };
  }
  return false;
}

function parseStreamErrorMessage(text: string): string | undefined {
  try {
    const parsed = JSON.parse(text) as ChatCompletionResponse;
    return parsed.error?.message;
  } catch {
    return undefined;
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
