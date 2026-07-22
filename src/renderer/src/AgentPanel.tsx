import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  FileText,
  Folder,
  History,
  LoaderCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  X
} from 'lucide-react';
import { AGENT_PROVIDER_PRESETS } from '../../shared/agentProviders';
import type {
  AgentContextSelection,
  AgentConversation,
  AgentConversationMessage,
  AgentConversationSummary,
  AgentProviderType,
  AgentSettings,
  AgentSourceReadStatus,
  DocumentItem,
  ProjectDetails,
  UpdateAgentSettingsInput
} from '../../shared/types';
import { AgentConversationList } from './AgentConversationList';
import { AgentRunSteps, AgentViewedFiles } from './AgentRunSteps';

export interface AgentPanelProps {
  projectDetails: ProjectDetails;
  contextSelections: AgentContextSelection[];
  settings: AgentSettings;
  conversations: AgentConversationSummary[];
  activeConversation: AgentConversation | null;
  isLoading: boolean;
  onClose: () => void;
  onOpenSettings: () => Promise<void>;
  onRemoveContext: (selection: AgentContextSelection) => void;
  onResetContext: () => void;
  onOpenDocument: (documentId: string) => Promise<void>;
  onCreateConversation: () => Promise<void>;
  onSelectConversation: (id: string) => Promise<void>;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onSend: (question: string) => Promise<void>;
  onCancel: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onUpdateModel?: (input: UpdateAgentSettingsInput) => Promise<void>;
}

export function AgentPanel(props: AgentPanelProps): JSX.Element {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [isUiActionPending, setIsUiActionPending] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const shouldStickToBottomRef = useRef<boolean>(true);
  const cancelRequestedRef = useRef<boolean>(false);

  const activeConversation = props.activeConversation;
  const effectiveContextSelections = activeConversation?.contextSelections ?? props.contextSelections;
  const messages = activeConversation?.messages ?? [];
  const isRunning = activeConversation?.status === 'running' || isSending;
  const isBusy = props.isLoading || isUiActionPending;
  const draftKey = activeConversation?.id ?? '__new-conversation__';
  const question = drafts[draftKey] ?? '';
  const contextDocuments = useMemo(
    () => resolveContextDocuments(props.projectDetails, effectiveContextSelections),
    [effectiveContextSelections, props.projectDetails]
  );
  const contextSummary = summarizeContext(contextDocuments);
  const providerLabel = AGENT_PROVIDER_PRESETS[props.settings.provider].label;
  const lastUserQuestion = findLastUserQuestion(messages);
  const hasMessageError = messages.some((message) => Boolean(message.error));

  useEffect(() => {
    shouldStickToBottomRef.current = true;
    scrollMessagesToBottom(messagesRef.current);
  }, [activeConversation?.id]);

  useEffect(() => {
    if (!isHistoryOpen && (shouldStickToBottomRef.current || isRunning)) {
      scrollMessagesToBottom(messagesRef.current);
    }
  }, [activeConversation?.updatedAt, isHistoryOpen, isRunning, messages.length]);

  function updateQuestion(nextQuestion: string): void {
    setDrafts((current) => ({ ...current, [draftKey]: nextQuestion }));
  }

  async function runUiAction(action: () => Promise<void>): Promise<boolean> {
    if (isBusy) {
      return false;
    }
    setIsUiActionPending(true);
    setPanelError(null);
    try {
      await action();
      return true;
    } catch (error) {
      setPanelError(toErrorMessage(error));
      return false;
    } finally {
      setIsUiActionPending(false);
    }
  }

  async function createConversation(): Promise<void> {
    if (await runUiAction(props.onCreateConversation)) {
      setIsHistoryOpen(false);
    }
  }

  async function selectConversation(id: string): Promise<void> {
    if (await runUiAction(() => props.onSelectConversation(id))) {
      setIsHistoryOpen(false);
    }
  }

  async function submitQuestion(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const normalizedQuestion = question.trim();
    if (!normalizedQuestion || !activeConversation || isRunning || isBusy) {
      return;
    }

    shouldStickToBottomRef.current = true;
    if (await sendQuestion(normalizedQuestion)) {
      setDrafts((current) => ({ ...current, [draftKey]: '' }));
    }
  }

  async function retryLastQuestion(): Promise<void> {
    if (!lastUserQuestion || isRunning || isBusy) {
      return;
    }
    shouldStickToBottomRef.current = true;
    await sendQuestion(lastUserQuestion);
  }

  async function sendQuestion(nextQuestion: string): Promise<boolean> {
    if (!activeConversation || isRunning || isBusy) return false;
    cancelRequestedRef.current = false;
    setIsSending(true);
    setPanelError(null);
    try {
      await props.onSend(nextQuestion);
      return true;
    } catch (error) {
      if (!cancelRequestedRef.current) setPanelError(toErrorMessage(error));
      return false;
    } finally {
      setIsSending(false);
    }
  }

  async function cancelRun(): Promise<void> {
    if (!isRunning || isCancelling) return;
    cancelRequestedRef.current = true;
    setIsCancelling(true);
    setPanelError(null);
    try {
      await props.onCancel();
    } catch (error) {
      setPanelError(toErrorMessage(error));
    } finally {
      setIsCancelling(false);
    }
  }

  function handleMessagesScroll(event: React.UIEvent<HTMLDivElement>): void {
    const element = event.currentTarget;
    shouldStickToBottomRef.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 48;
  }

  const conversationStatusLabel = activeConversation
    ? getConversationStatusLabel(activeConversation.status, activeConversation.messageCount)
    : '尚未创建会话';

  return (
    <aside className="agent-panel" aria-label="智能问答">
      <header className="agent-panel-header">
        <button
          className={isHistoryOpen ? 'icon-button agent-header-action active' : 'icon-button agent-header-action'}
          type="button"
          title={isHistoryOpen ? '返回当前会话' : '历史会话'}
          aria-label={isHistoryOpen ? '返回当前会话' : '打开历史会话'}
          aria-pressed={isHistoryOpen}
          aria-controls="agent-panel-history"
          onClick={() => {
            setPanelError(null);
            setIsHistoryOpen((open) => !open);
          }}
        >
          <History size={16} />
        </button>
        <div className="agent-panel-heading">
          <div className="agent-panel-title" title={activeConversation?.title ?? '智能问答'}>
            {isHistoryOpen ? '历史会话' : activeConversation?.title ?? '智能问答'}
          </div>
          <div className="agent-panel-subtitle">
            {isHistoryOpen ? `${props.conversations.length} 个项目会话` : conversationStatusLabel}
          </div>
        </div>
        <div className="agent-panel-header-actions">
          <button
            className="icon-button agent-header-action"
            type="button"
            title="新建会话"
            aria-label="新建会话"
            disabled={isBusy || isRunning}
            onClick={() => void createConversation()}
          >
            <Plus size={17} />
          </button>
          <button
            className="icon-button agent-header-action"
            type="button"
            title="关闭智能问答"
            aria-label="关闭智能问答"
            onClick={props.onClose}
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {isHistoryOpen ? (
        <AgentConversationList
          id="agent-panel-history"
          conversations={props.conversations}
          activeConversationId={activeConversation?.id ?? null}
          isLoading={isBusy}
          onCreate={createConversation}
          onSelect={selectConversation}
          onRename={props.onRenameConversation}
          onDelete={props.onDeleteConversation}
          onRefresh={props.onRefresh}
        />
      ) : (
        <div className="agent-panel-body">
          <AgentContextSummary
            projectDetails={props.projectDetails}
            selections={effectiveContextSelections}
            documents={contextDocuments}
            summary={contextSummary}
            disabled={isBusy || isRunning}
            onRemoveContext={props.onRemoveContext}
            onResetContext={props.onResetContext}
          />

          <div
            ref={messagesRef}
            className="agent-messages"
            aria-live="polite"
            aria-busy={isRunning}
            tabIndex={0}
            onScroll={handleMessagesScroll}
          >
            {!activeConversation ? (
              <AgentStartState
                title="开始一次文档查询"
                description="新建会话后，智能体会搜索并读取当前项目范围内的文档，再基于实际来源回答。"
                actionLabel="新建会话"
                disabled={isBusy}
                onAction={() => void createConversation()}
              />
            ) : messages.length === 0 ? (
              <AgentStartState
                title="询问当前上下文"
                description="可以总结内容、定位要求、比较文档，或追问某项规则的出处。"
                actionLabel=""
                disabled={false}
                onAction={() => undefined}
                onUsePrompt={updateQuestion}
              />
            ) : (
              messages.map((message, index) => (
                <AgentMessageView
                  key={message.id}
                  message={message}
                  previousUserQuestion={findPreviousUserQuestion(messages, index)}
                  isConversationRunning={isRunning}
                  isBusy={isBusy}
                  onOpenDocument={props.onOpenDocument}
                  onRetry={async (retryQuestion) => {
                    await sendQuestion(retryQuestion);
                  }}
                />
              ))
            )}

            {isRunning && !messages.some((message) => message.status === 'pending' && message.role === 'assistant') && (
              <div className="agent-live-status" role="status">
                <LoaderCircle className="agent-spin" size={15} />
                正在分析问题并查询项目文档…
              </div>
            )}

            {activeConversation?.lastError && !hasMessageError && (
              <div className="agent-run-error" role="alert">
                <AlertCircle size={16} />
                <div>
                  <strong>本轮查询失败</strong>
                  <span>{activeConversation.lastError}</span>
                  {lastUserQuestion && (
                    <button type="button" disabled={isBusy || isRunning} onClick={() => void retryLastQuestion()}>
                      <RefreshCw size={13} />
                      重试
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {panelError && <div className="agent-error" role="alert">{panelError}</div>}
          {!props.settings.apiKeyConfigured && (
            <button className="agent-configure" type="button" onClick={() => void props.onOpenSettings()}>
              先配置大模型 API
            </button>
          )}

          <form className="agent-composer" onSubmit={(event) => void submitQuestion(event)}>
            <div className="agent-composer-shell">
              <textarea
                value={question}
                disabled={!props.settings.apiKeyConfigured || !activeConversation || isRunning || isBusy}
                placeholder={getComposerPlaceholder(props.settings.apiKeyConfigured, activeConversation, isRunning)}
                rows={3}
                aria-label="输入关于当前上下文的问题"
                onChange={(event) => updateQuestion(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className="agent-composer-actions">
                <AgentModelSelector
                  settings={props.settings}
                  disabled={isRunning || isBusy}
                  onUpdateModel={props.onUpdateModel}
                />
                {isRunning ? (
                  <button
                    className="agent-stop"
                    type="button"
                    disabled={isCancelling}
                    onClick={() => void cancelRun()}
                  >
                    <Square size={13} fill="currentColor" />
                    停止
                  </button>
                ) : (
                  <button
                    className="primary-button agent-send"
                    type="submit"
                    disabled={!props.settings.apiKeyConfigured || !activeConversation || !question.trim() || isBusy}
                  >
                    <Send size={15} />
                    发送
                  </button>
                )}
              </div>
            </div>
            <div className="agent-privacy-note">本地及在线文档内容仅在查询时发送到 {providerLabel}。</div>
          </form>
        </div>
      )}
    </aside>
  );
}

function AgentContextSummary(props: {
  projectDetails: ProjectDetails;
  selections: AgentContextSelection[];
  documents: DocumentItem[];
  summary: ContextSummary;
  disabled: boolean;
  onRemoveContext: (selection: AgentContextSelection) => void;
  onResetContext: () => void;
}): JSX.Element {
  const contextLabel = props.selections.length === 0
    ? '整个项目'
    : `${props.selections.length} 个条目`;

  return (
    <details className="agent-context-summary">
      <summary className="agent-context-summary-toggle">
        <span className="agent-context-summary-label">
          <Folder size={14} />
          <strong>上下文</strong>
          <span>{contextLabel}</span>
        </span>
        <span className="agent-context-summary-count">
          {props.documents.length} 个文档
          <ChevronDown size={14} />
        </span>
      </summary>
      <div className="agent-context-body">
        <div className="agent-context-heading">
          <span>当前会话查询范围</span>
          {props.selections.length > 0 && (
            <button
              className="agent-context-reset"
              type="button"
              disabled={props.disabled}
              onClick={props.onResetContext}
            >
              <RotateCcw size={13} />
              恢复整个项目
            </button>
          )}
        </div>
        {props.selections.length === 0 ? (
          <div className="agent-context-default">
            <Folder size={15} />
            <span>
              <strong>整个项目</strong>
              <small>未指定条目，智能体可查询项目内全部已登记文档。</small>
            </span>
          </div>
        ) : (
          <div className="agent-context-chips">
            {props.selections.map((selection) => {
              const label = contextSelectionLabel(props.projectDetails, selection);
              return (
                <span className="agent-context-chip" key={`${selection.kind}:${selection.id}`} title={label}>
                  {selection.kind === 'directory' ? <Folder size={13} /> : <FileText size={13} />}
                  <span>{label ?? selection.id}</span>
                  <button
                    type="button"
                    title="从上下文移除"
                    aria-label={`从上下文移除 ${label ?? selection.id}`}
                    disabled={props.disabled}
                    onClick={() => props.onRemoveContext(selection)}
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })}
            <small>目录自动包含子目录，重复文档会被去除。</small>
          </div>
        )}
        <div className="agent-context-metrics" role="list" aria-label="上下文文档统计">
          <ContextMetric value={props.summary.total} label="文档" />
          <ContextMetric value={props.summary.readableLocal} label="文本" />
          <ContextMetric value={props.summary.online} label="在线" />
          <ContextMetric value={props.summary.readableLocal + props.summary.online} label="候选" />
          <ContextMetric value={props.summary.metadataOnly} label="元数据" />
        </div>
      </div>
    </details>
  );
}

function AgentMessageView(props: {
  message: AgentConversationMessage;
  previousUserQuestion?: string;
  isConversationRunning: boolean;
  isBusy: boolean;
  onOpenDocument: (documentId: string) => Promise<void>;
  onRetry: (question: string) => Promise<void>;
}): JSX.Element {
  const { message } = props;
  const isPending = message.status === 'pending';
  const canRetry = (message.status === 'failed' || message.status === 'interrupted')
    && Boolean(props.previousUserQuestion);

  if (message.role === 'user') {
    return (
      <article className={`agent-message user ${message.status}`}>
        <div className="agent-message-role">
          <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
          <span>你</span>
        </div>
        <div className="agent-message-content">{message.content}</div>
        {message.status === 'cancelled' && <div className="agent-message-state">已停止</div>}
        {message.error && <div className="agent-message-error">{message.error}</div>}
      </article>
    );
  }

  return (
    <article className={`agent-message assistant ${message.status}`}>
      <div className="agent-message-role">
        <span className="agent-message-avatar"><Sparkles size={13} /></span>
        <span className="agent-message-sender">项目助手</span>
        <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
      </div>
      {message.steps && message.steps.length > 0 && (
        <AgentRunSteps steps={message.steps} status={message.status} />
      )}
      {message.sources && message.sources.length > 0 && (
        <AgentViewedFiles
          sources={message.sources}
          status={message.status}
          onOpenDocument={props.onOpenDocument}
        />
      )}
      {message.content ? (
        <div className="agent-message-content">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{ a: NonNavigatingMarkdownLink }}
          >
            {message.content}
          </ReactMarkdown>
        </div>
      ) : isPending ? (
        <div className="agent-thinking-indicator" role="status">
          <span className="agent-thinking-dots" aria-hidden="true">
            <span></span>
            <span></span>
            <span></span>
          </span>
          正在查询项目文档…
        </div>
      ) : null}
      {message.content && !isPending && (
        <div className="agent-message-actions">
          <MessageCopyButton content={message.content} />
          {canRetry && (
            <button
              className="agent-message-action"
              type="button"
              title="重新生成"
              aria-label="重新生成"
              disabled={props.isBusy || props.isConversationRunning}
              onClick={() => void props.onRetry(props.previousUserQuestion as string)}
            >
              <RefreshCw size={14} />
            </button>
          )}
        </div>
      )}
      {(message.error || message.status === 'failed' || message.status === 'interrupted') && (
        <div className="agent-run-error" role="alert">
          <AlertCircle size={16} />
          <div>
            <strong>本轮查询失败</strong>
            <span>{message.error ?? '智能体未能完成本轮文档查询。'}</span>
            {canRetry && (
              <button
                type="button"
                disabled={props.isBusy || props.isConversationRunning}
                onClick={() => void props.onRetry(props.previousUserQuestion as string)}
              >
                <RefreshCw size={13} />
                重试
              </button>
            )}
          </div>
        </div>
      )}
      {message.status === 'cancelled' && <div className="agent-message-state">本轮查询已停止</div>}
      {message.status === 'interrupted' && <div className="agent-message-state">本轮查询已中断，可重新发送</div>}
    </article>
  );
}

export function isAllowedMarkdownHttpUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/**
 * There is no renderer API for opening arbitrary URLs through Electron's main
 * process. Keep model- and document-authored links non-navigable until such a
 * controlled API exists; the protocol check still distinguishes safe display
 * metadata from blocked schemes and relative paths.
 */
export function NonNavigatingMarkdownLink(
  props: React.AnchorHTMLAttributes<HTMLAnchorElement>
): JSX.Element {
  const isAllowedHttpUrl = isAllowedMarkdownHttpUrl(props.href);
  return (
    <span
      className={isAllowedHttpUrl ? 'markdown-link-text' : 'markdown-link-text blocked'}
      data-markdown-link={isAllowedHttpUrl ? 'http' : 'blocked'}
      title={isAllowedHttpUrl
        ? `链接地址：${props.href}（当前预览不支持直接打开）`
        : '已阻止非 HTTP(S) 链接'}
    >
      {props.children}
    </span>
  );
}

function AgentStartState(props: {
  title: string;
  description: string;
  actionLabel: string;
  disabled: boolean;
  onAction: () => void;
  onUsePrompt?: (prompt: string) => void;
}): JSX.Element {
  return (
    <div className="agent-empty">
      <span className="agent-empty-icon"><Sparkles size={18} /></span>
      <strong>{props.title}</strong>
      <span>{props.description}</span>
      {props.actionLabel && (
        <button className="primary-button" type="button" disabled={props.disabled} onClick={props.onAction}>
          <Plus size={15} />
          {props.actionLabel}
        </button>
      )}
      {props.onUsePrompt && (
        <div className="agent-starter-prompts" aria-label="问题示例">
          {['总结当前项目的主要内容', '查找与当前需求相关的文档', '比较上下文中的规则差异'].map((prompt) => (
            <button type="button" key={prompt} onClick={() => props.onUsePrompt?.(prompt)}>{prompt}</button>
          ))}
        </div>
      )}
    </div>
  );
}

interface ContextSummary {
  total: number;
  readableLocal: number;
  online: number;
  metadataOnly: number;
}

function ContextMetric(props: { value: number; label: string }): JSX.Element {
  return <div role="listitem"><strong>{props.value}</strong><span>{props.label}</span></div>;
}

function resolveContextDocuments(details: ProjectDetails, selections: AgentContextSelection[]): DocumentItem[] {
  if (selections.length === 0) {
    return details.documents;
  }
  const documentIds = new Set<string>();
  for (const selection of selections) {
    if (selection.kind === 'document') {
      documentIds.add(selection.id);
      continue;
    }
    const directoryIds = collectDirectoryIds(details, selection.id);
    details.documents.forEach((document) => {
      if (directoryIds.has(document.directoryId)) {
        documentIds.add(document.id);
      }
    });
  }
  return details.documents.filter((document) => documentIds.has(document.id));
}

function collectDirectoryIds(details: ProjectDetails, rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  const pending = [rootId];
  while (pending.length > 0) {
    const parentId = pending.shift();
    details.treeNodes.forEach((node) => {
      if (node.parentId === parentId && !ids.has(node.id)) {
        ids.add(node.id);
        pending.push(node.id);
      }
    });
  }
  return ids;
}

function contextSelectionLabel(details: ProjectDetails, selection: AgentContextSelection): string | undefined {
  return selection.kind === 'directory'
    ? details.treeNodes.find((node) => node.id === selection.id)?.relativePath
    : details.documents.find((document) => document.id === selection.id)?.projectRelativePath;
}

function summarizeContext(documents: DocumentItem[]): ContextSummary {
  const readableLocal = documents.filter(
    (document) => document.kind !== 'online' && /\.(?:md|markdown|txt|json|csv|log|xml|ya?ml)$/i.test(document.projectRelativePath)
  ).length;
  const online = documents.filter((document) => document.kind === 'online').length;
  return {
    total: documents.length,
    readableLocal,
    online,
    metadataOnly: documents.length - readableLocal - online
  };
}

function sourceStatusLabel(status: AgentSourceReadStatus): string {
  return {
    included: '正文已读取',
    'metadata-only': '仅元数据',
    'login-required': '需要登录',
    unsupported: '无法提取',
    timeout: '加载超时',
    failed: '读取失败'
  }[status];
}

function getConversationStatusLabel(status: AgentConversation['status'], messageCount: number): string {
  if (status === 'running') return '正在查询项目文档';
  if (status === 'failed') return '上次查询失败，可重试';
  if (status === 'cancelled') return '上次查询已停止';
  if (status === 'interrupted') return '上次查询已中断，可重试';
  return messageCount > 0 ? `${messageCount} 条消息` : '新会话';
}

function getComposerPlaceholder(
  apiKeyConfigured: boolean,
  conversation: AgentConversation | null,
  isRunning: boolean
): string {
  if (!apiKeyConfigured) return '请先配置大模型 API';
  if (!conversation) return '请先新建或选择一个会话';
  if (isRunning) return '智能体正在查询，可点击停止';
  return '询问当前上下文中的文档…';
}

function findLastUserQuestion(messages: AgentConversationMessage[]): string | undefined {
  return [...messages].reverse().find((message) => message.role === 'user')?.content;
}

function findPreviousUserQuestion(messages: AgentConversationMessage[], beforeIndex: number): string | undefined {
  for (let index = beforeIndex - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') {
      return messages[index].content;
    }
  }
  return undefined;
}

function formatMessageTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(date);
}

function scrollMessagesToBottom(element: HTMLDivElement | null): void {
  if (element) {
    element.scrollTop = element.scrollHeight;
  }
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// 消息复制按钮
function MessageCopyButton(props: { content: string }): JSX.Element {
  const [copied, setCopied] = useState(false);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(props.content);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = props.content;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button
      className={copied ? 'agent-message-action copied' : 'agent-message-action'}
      type="button"
      title={copied ? '已复制' : '复制回答'}
      aria-label={copied ? '已复制' : '复制回答'}
      onClick={() => void copy()}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}

// 模型选择器组件
interface ModelOption {
  provider: AgentProviderType;
  model: string;
  label: string;
  providerLabel: string;
}

const MODEL_OPTIONS: ModelOption[] = [
  { provider: 'kimi', model: 'kimi-k2', label: 'Kimi-K2', providerLabel: 'Kimi' },
  { provider: 'deepseek', model: 'deepseek-chat', label: 'DeepSeek-Chat', providerLabel: 'DeepSeek' },
  { provider: 'openai', model: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', providerLabel: 'OpenAI' },
  { provider: 'openai', model: 'gpt-4.1', label: 'GPT-4.1', providerLabel: 'OpenAI' },
];

function AgentModelSelector(props: {
  settings: AgentSettings;
  disabled: boolean;
  onUpdateModel?: (input: UpdateAgentSettingsInput) => Promise<void>;
}): JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const currentModel = MODEL_OPTIONS.find(
    (option) => option.provider === props.settings.provider && option.model === props.settings.model
  );
  const displayLabel = currentModel?.label ?? props.settings.model;

  useEffect(() => {
    function handleClickOutside(event: MouseEvent): void {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  async function selectModel(option: ModelOption): Promise<void> {
    if (!props.onUpdateModel || isUpdating) return;
    setIsUpdating(true);
    try {
      const preset = AGENT_PROVIDER_PRESETS[option.provider];
      await props.onUpdateModel({
        provider: option.provider,
        baseUrl: preset.baseUrl,
        model: option.model
      });
      setIsOpen(false);
    } catch (error) {
      console.error('Failed to update model:', error);
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <div className="agent-model-selector" ref={dropdownRef}>
      <button
        className={`agent-model-trigger ${isOpen ? 'open' : ''}`}
        type="button"
        disabled={props.disabled || isUpdating || !props.onUpdateModel}
        onClick={() => setIsOpen(!isOpen)}
        title={`当前模型: ${displayLabel}`}
      >
        <Cpu size={13} />
        <span>{displayLabel}</span>
        <ChevronDown size={12} className={isOpen ? 'rotated' : ''} />
      </button>
      {isOpen && (
        <div className="agent-model-dropdown">
          {MODEL_OPTIONS.map((option) => {
            const isSelected = option.provider === props.settings.provider && option.model === props.settings.model;
            return (
              <button
                key={`${option.provider}-${option.model}`}
                className={`agent-model-option ${isSelected ? 'selected' : ''}`}
                type="button"
                disabled={isUpdating}
                onClick={() => void selectModel(option)}
              >
                <span className="agent-model-option-check">
                  {isSelected && <Check size={13} />}
                </span>
                <span className="agent-model-option-label">{option.label}</span>
                <span className="agent-model-option-provider">{option.providerLabel}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
