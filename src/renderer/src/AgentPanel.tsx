import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertCircle,
  ArrowDown,
  AtSign,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  FileText,
  Folder,
  History,
  LoaderCircle,
  Pencil,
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
  onAddContext: (selection: AgentContextSelection) => void;
  onOpenDocument: (documentId: string) => Promise<void>;
  onLoginDocument?: (documentId: string) => Promise<void>;
  onCreateConversation: () => Promise<void>;
  onSelectConversation: (id: string) => Promise<void>;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onSend: (question: string) => Promise<void>;
  onEditMessage: (messageId: string, question: string) => Promise<void>;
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
  const [isAtBottom, setIsAtBottom] = useState<boolean>(true);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const shouldStickToBottomRef = useRef<boolean>(true);
  const cancelRequestedRef = useRef<boolean>(false);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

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
  const providerLabel = AGENT_PROVIDER_PRESETS[props.settings.provider].label;
  const lastUserQuestion = findLastUserQuestion(messages);
  const hasMessageError = messages.some((message) => Boolean(message.error));

  useEffect(() => {
    shouldStickToBottomRef.current = true;
    setIsAtBottom(true);
    scrollMessagesToBottom(messagesRef.current);
  }, [activeConversation?.id]);

  useEffect(() => {
    if (!isHistoryOpen && (shouldStickToBottomRef.current || isRunning)) {
      scrollMessagesToBottom(messagesRef.current);
    }
  }, [activeConversation?.updatedAt, isHistoryOpen, isRunning, messages.length]);

  useEffect(() => {
    // Return focus to the composer once a run settles or the conversation switches,
    // matching Qoder's flow where the caret is always ready for the next question.
    if (!isHistoryOpen && !isRunning && !isBusy && props.settings.apiKeyConfigured) {
      composerRef.current?.focus();
    }
  }, [activeConversation?.id, isHistoryOpen, isRunning, isBusy, props.settings.apiKeyConfigured]);

  // Panel-level keyboard shortcuts. The "@" picker and the message editor handle their own
  // Escape inside their textareas, so here we only cover the history sidebar plus the
  // Qoder-style focus/new-conversation accelerators. Ctrl/Cmd+K is already the global search.
  useEffect(() => {
    function handlePanelKeydown(event: KeyboardEvent): void {
      const target = event.target as HTMLElement | null;
      const isEditableTarget = Boolean(target?.closest('input, textarea, [contenteditable="true"]'));

      if (event.key === 'Escape' && isHistoryOpen && !isEditableTarget) {
        event.preventDefault();
        setIsHistoryOpen(false);
        return;
      }
      if (event.altKey || event.shiftKey || (!event.ctrlKey && !event.metaKey)) {
        return;
      }
      const key = event.key.toLocaleLowerCase();
      if (key === 'l') {
        event.preventDefault();
        composerRef.current?.focus();
        composerRef.current?.select();
      } else if (key === 'n') {
        if (isRunning || isBusy) {
          return;
        }
        event.preventDefault();
        void createConversation();
      }
    }
    window.addEventListener('keydown', handlePanelKeydown);
    return () => window.removeEventListener('keydown', handlePanelKeydown);
    // createConversation is stable enough for this panel-scoped listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHistoryOpen, isRunning, isBusy]);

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

  async function submitQuestion(): Promise<void> {
    const normalizedQuestion = question.trim();
    if (!normalizedQuestion || isRunning || isBusy) {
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
    // No active conversation is fine: onSend creates one for the current context first.
    if (isRunning || isBusy) return false;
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
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
    shouldStickToBottomRef.current = atBottom;
    setIsAtBottom(atBottom);
  }

  function scrollToBottom(): void {
    shouldStickToBottomRef.current = true;
    setIsAtBottom(true);
    scrollMessagesToBottom(messagesRef.current);
  }

  async function submitEditedMessage(messageId: string, nextQuestion: string): Promise<void> {
    const normalized = nextQuestion.trim();
    if (!normalized || isRunning || isBusy) {
      return;
    }
    cancelRequestedRef.current = false;
    shouldStickToBottomRef.current = true;
    setIsSending(true);
    setPanelError(null);
    try {
      await props.onEditMessage(messageId, normalized);
      setEditingMessageId(null);
    } catch (error) {
      if (!cancelRequestedRef.current) setPanelError(toErrorMessage(error));
    } finally {
      setIsSending(false);
    }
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
          <div className="agent-messages-wrap">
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
                    isEditing={editingMessageId === message.id}
                    onOpenDocument={props.onOpenDocument}
                    onLoginDocument={props.onLoginDocument}
                    onRetry={async (retryQuestion) => {
                      await sendQuestion(retryQuestion);
                    }}
                    onBeginEdit={() => {
                      setPanelError(null);
                      setEditingMessageId(message.id);
                    }}
                    onCancelEdit={() => setEditingMessageId(null)}
                    onSubmitEdit={async (nextQuestion) => {
                      await submitEditedMessage(message.id, nextQuestion);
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

            {!isAtBottom && messages.length > 0 && (
              <button
                className="agent-scroll-bottom"
                type="button"
                title="回到底部"
                aria-label="回到底部"
                onClick={scrollToBottom}
              >
                <ArrowDown size={16} />
              </button>
            )}
          </div>

          {panelError && <div className="agent-error" role="alert">{panelError}</div>}
          {!props.settings.apiKeyConfigured && (
            <button className="agent-configure" type="button" onClick={() => void props.onOpenSettings()}>
              先配置大模型 API
            </button>
          )}

          <AgentComposer
            textareaRef={composerRef}
            projectDetails={props.projectDetails}
            selections={effectiveContextSelections}
            contextDocumentCount={contextDocuments.length}
            settings={props.settings}
            activeConversation={activeConversation}
            question={question}
            isRunning={isRunning}
            isBusy={isBusy}
            isCancelling={isCancelling}
            providerLabel={providerLabel}
            onQuestionChange={updateQuestion}
            onSubmit={() => void submitQuestion()}
            onCancel={() => void cancelRun()}
            onAddContext={props.onAddContext}
            onRemoveContext={props.onRemoveContext}
            onResetContext={props.onResetContext}
            onUpdateModel={props.onUpdateModel}
            lastUserQuestion={lastUserQuestion}
          />
        </div>
      )}
    </aside>
  );
}

interface ContextCandidate {
  selection: AgentContextSelection;
  label: string;
  path: string;
}

// Cap how many rows the picker renders at once; everything stays reachable via search.
const MAX_CONTEXT_PICKER_ITEMS = 200;

/**
 * Qoder-style composer: a card with a context bar (pills + "@ add context"), an
 * auto-growing textarea that opens an inline "@" picker, and a footer with the mode
 * chip, model selector, and send/stop button.
 */
function AgentComposer(props: {
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  projectDetails: ProjectDetails;
  selections: AgentContextSelection[];
  contextDocumentCount: number;
  settings: AgentSettings;
  activeConversation: AgentConversation | null;
  question: string;
  isRunning: boolean;
  isBusy: boolean;
  isCancelling: boolean;
  providerLabel: string;
  onQuestionChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  onAddContext: (selection: AgentContextSelection) => void;
  onRemoveContext: (selection: AgentContextSelection) => void;
  onResetContext: () => void;
  onUpdateModel?: (input: UpdateAgentSettingsInput) => Promise<void>;
  lastUserQuestion?: string;
}): JSX.Element {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const pickerOpenedByMentionRef = useRef(false);
  const pickerSearchRef = useRef<HTMLInputElement | null>(null);
  // A missing conversation must not lock the composer: sending auto-creates one.
  const composerDisabled = !props.settings.apiKeyConfigured || props.isRunning || props.isBusy;

  const candidates = useMemo(
    () => buildContextCandidates(props.projectDetails, props.selections),
    [props.projectDetails, props.selections]
  );
  const filteredCandidates = useMemo(
    () => filterContextCandidates(candidates, pickerQuery),
    [candidates, pickerQuery]
  );
  const visibleCandidates = useMemo(
    () => filteredCandidates.slice(0, MAX_CONTEXT_PICKER_ITEMS),
    [filteredCandidates]
  );

  useEffect(() => {
    autoGrowTextarea(props.textareaRef.current);
  }, [props.question, props.textareaRef]);

  function openPicker(): void {
    if (composerDisabled) {
      return;
    }
    setPickerQuery('');
    setPickerOpen(true);
    pickerOpenedByMentionRef.current = false;
  }

  function commitCandidate(candidate: ContextCandidate): void {
    props.onAddContext(candidate.selection);
    if (pickerOpenedByMentionRef.current) {
      // Mention flow picks a single item: strip the "@keyword" trigger from the
      // question, close the picker and hand focus back to the composer.
      props.onQuestionChange(props.question.replace(/@[^\s@]*$/u, ''));
      pickerOpenedByMentionRef.current = false;
      setPickerOpen(false);
      setPickerQuery('');
      props.textareaRef.current?.focus();
      return;
    }
    // Keep the picker open so users can add multiple items in a row.
    // Only clear the search query to refresh the candidate list.
    setPickerQuery('');
    pickerSearchRef.current?.focus();
  }

  function handleChange(value: string): void {
    props.onQuestionChange(value);
    const mention = /@([^\s@]*)$/u.exec(value);
    if (mention) {
      setPickerQuery(mention[1]);
      setPickerOpen(true);
      pickerOpenedByMentionRef.current = true;
    } else if (pickerOpen && pickerOpenedByMentionRef.current) {
      // Only close the picker when the "@" trigger disappears;
      // do not close if the picker was opened via the button.
      setPickerOpen(false);
      pickerOpenedByMentionRef.current = false;
    }
  }

  return (
    <form
      className="agent-composer"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
    >
      <div className="agent-composer-card">
        <AgentContextBar
          projectDetails={props.projectDetails}
          selections={props.selections}
          contextDocumentCount={props.contextDocumentCount}
          disabled={composerDisabled}
          isRunning={props.isRunning}
          isBusy={props.isBusy}
          pickerOpen={pickerOpen}
          onTogglePicker={() => (pickerOpen ? setPickerOpen(false) : openPicker())}
          onRemoveContext={props.onRemoveContext}
          onResetContext={props.onResetContext}
        />

        {pickerOpen && (
          <AgentContextPicker
            candidates={visibleCandidates}
            hiddenCandidateCount={filteredCandidates.length - visibleCandidates.length}
            query={pickerQuery}
            searchInputRef={pickerSearchRef}
            isWholeProject={props.selections.length === 0}
            onQueryChange={setPickerQuery}
            onSelect={commitCandidate}
            onResetContext={() => {
              props.onResetContext();
              setPickerOpen(false);
              setPickerQuery('');
              props.textareaRef.current?.focus();
            }}
            onClose={() => setPickerOpen(false)}
          />
        )}

        <div className="agent-composer-input">
          <textarea
            ref={props.textareaRef}
            value={props.question}
            disabled={composerDisabled}
            placeholder={getComposerPlaceholder(props.settings.apiKeyConfigured, props.activeConversation, props.isRunning)}
            rows={1}
            aria-label="输入关于当前上下文的问题"
            onChange={(event) => handleChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && pickerOpen) {
                event.preventDefault();
                setPickerOpen(false);
                return;
              }
              // Recall the previous question into an empty composer, mirroring shell history.
              if (
                event.key === 'ArrowUp'
                && !pickerOpen
                && !props.question
                && props.lastUserQuestion
                && event.currentTarget.selectionStart === 0
              ) {
                event.preventDefault();
                props.onQuestionChange(props.lastUserQuestion);
                return;
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                // Enter inside the textarea always means "send": the picker only owns
                // keys while focus is inside it, so close it and submit.
                event.preventDefault();
                if (pickerOpen) {
                  setPickerOpen(false);
                  pickerOpenedByMentionRef.current = false;
                }
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
        </div>

        <div className="agent-composer-footer">
          <span className="agent-mode-chip" title="文档问答（只读）">
            <Sparkles size={12} />
            Ask
          </span>
          <div className="agent-composer-footer-actions">
            <AgentModelSelector
              settings={props.settings}
              disabled={props.isRunning || props.isBusy}
              onUpdateModel={props.onUpdateModel}
            />
            {props.isRunning ? (
              <button
                className="agent-stop"
                type="button"
                disabled={props.isCancelling}
                onClick={props.onCancel}
              >
                <Square size={13} fill="currentColor" />
                停止
              </button>
            ) : (
              <button
                className="primary-button agent-send"
                type="submit"
                disabled={composerDisabled || !props.question.trim()}
              >
                <Send size={15} />
                发送
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="agent-privacy-note">本地及在线文档内容仅在查询时发送到 {props.providerLabel}。</div>
    </form>
  );
}

/**
 * Collapsible context bar: a one-line summary (context count + document count) that
 * expands inline to reveal the full pill list and management actions. Keeps the
 * composer compact by default while still making context visible and editable.
 */
function AgentContextBar(props: {
  projectDetails: ProjectDetails;
  selections: AgentContextSelection[];
  contextDocumentCount: number;
  disabled: boolean;
  isRunning: boolean;
  isBusy: boolean;
  pickerOpen: boolean;
  onTogglePicker: () => void;
  onRemoveContext: (selection: AgentContextSelection) => void;
  onResetContext: () => void;
}): JSX.Element {
  const [isExpanded, setIsExpanded] = useState(false);
  const hasSelections = props.selections.length > 0;
  const summaryLabel = hasSelections
    ? `${props.selections.length} 个上下文`
    : '整个项目';

  return (
    <div className={isExpanded ? 'agent-context-bar expanded' : 'agent-context-bar'}>
      <button
        className="agent-context-toggle"
        type="button"
        aria-expanded={isExpanded}
        title={isExpanded ? '收起上下文管理' : '展开上下文管理'}
        onClick={() => setIsExpanded((open) => !open)}
      >
        {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <Folder size={13} />
        <span className="agent-context-toggle-label">{summaryLabel}</span>
        <span className="agent-context-toggle-count">{props.contextDocumentCount} 个文档</span>
      </button>
      <button
        className={props.pickerOpen ? 'agent-context-add active' : 'agent-context-add'}
        type="button"
        disabled={props.disabled}
        title="添加上下文"
        aria-label="添加上下文"
        onClick={props.onTogglePicker}
      >
        <AtSign size={13} />
        添加
      </button>
      {isExpanded && (
        <div className="agent-context-detail">
          {!hasSelections ? (
            <div className="agent-context-detail-empty">
              未指定条目，可查询整个项目。点击「添加」选择文档或目录。
            </div>
          ) : (
            <>
              <div className="agent-context-pills">
                {props.selections.map((selection) => {
                  const label = contextSelectionLabel(props.projectDetails, selection);
                  return (
                    <span className="agent-context-pill" key={`${selection.kind}:${selection.id}`} title={label}>
                      {selection.kind === 'directory' ? <Folder size={12} /> : <FileText size={12} />}
                      <span>{shortenPath(label ?? selection.id)}</span>
                      <button
                        type="button"
                        title="从上下文移除"
                        aria-label={`从上下文移除 ${label ?? selection.id}`}
                        disabled={props.isRunning || props.isBusy}
                        onClick={() => props.onRemoveContext(selection)}
                      >
                        <X size={11} />
                      </button>
                    </span>
                  );
                })}
              </div>
              <button
                className="agent-context-reset"
                type="button"
                disabled={props.isRunning || props.isBusy}
                onClick={props.onResetContext}
              >
                <RotateCcw size={12} />
                恢复整个项目
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function AgentContextPicker(props: {
  candidates: ContextCandidate[];
  hiddenCandidateCount: number;
  query: string;
  searchInputRef: React.RefObject<HTMLInputElement>;
  isWholeProject: boolean;
  onQueryChange: (query: string) => void;
  onSelect: (candidate: ContextCandidate) => void;
  onResetContext: () => void;
  onClose: () => void;
}): JSX.Element {
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Offer a one-tap "whole project" reset as the first row whenever the picker is opened
  // without a filter and the context is currently narrowed, mirroring Qoder's quick reset.
  const showWholeProject = !props.query.trim() && !props.isWholeProject;
  const optionCount = props.candidates.length + (showWholeProject ? 1 : 0);

  useEffect(() => {
    setActiveIndex(0);
  }, [props.query, props.candidates.length]);

  useEffect(() => {
    const container = listRef.current;
    const active = container?.querySelector('[aria-selected="true"]');
    active?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        props.onClose();
        return;
      }
      // Navigation keys only belong to the picker while focus is inside it,
      // so the composer textarea keeps Enter/arrows for its own editing.
      const target = event.target as Node | null;
      if (!containerRef.current || !target || !containerRef.current.contains(target)) {
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((index) => Math.min(index + 1, Math.max(optionCount - 1, 0)));
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((index) => Math.max(index - 1, 0));
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (showWholeProject && activeIndex === 0) {
          props.onResetContext();
          return;
        }
        const candidate = props.candidates[activeIndex - (showWholeProject ? 1 : 0)];
        if (candidate) {
          props.onSelect(candidate);
        }
      }
    }
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [activeIndex, optionCount, showWholeProject, props]);

  return (
    <div className="agent-context-picker" role="listbox" aria-label="选择上下文" ref={containerRef}>
      <div className="agent-context-picker-header">
        <span>选择文档或目录作为上下文</span>
        <kbd>Esc 关闭</kbd>
      </div>
      <div className="agent-context-picker-search">
        <input
          ref={props.searchInputRef}
          type="search"
          value={props.query}
          placeholder="搜索文档或目录…"
          aria-label="搜索文档或目录"
          autoFocus
          onChange={(event) => props.onQueryChange(event.target.value)}
        />
      </div>
      <div className="agent-context-picker-list" ref={listRef}>
        {showWholeProject && (
          <button
            type="button"
            role="option"
            aria-selected={activeIndex === 0}
            className={activeIndex === 0 ? 'agent-context-picker-item active' : 'agent-context-picker-item'}
            onMouseEnter={() => setActiveIndex(0)}
            onClick={() => props.onResetContext()}
          >
            <span className="agent-context-picker-icon">
              <Folder size={15} />
            </span>
            <span className="agent-context-picker-text">
              <span className="agent-context-picker-label">整个项目</span>
              <span className="agent-context-picker-path">清除筛选，查询全部文档</span>
            </span>
          </button>
        )}
        {props.candidates.length === 0 ? (
          <div className="agent-context-picker-empty">
            {props.query.trim() ? '没有匹配的文档或目录，按 Esc 关闭' : '没有可添加的文档或目录'}
          </div>
        ) : (
          props.candidates.map((candidate, index) => {
            const optionIndex = index + (showWholeProject ? 1 : 0);
            return (
              <button
                key={`${candidate.selection.kind}:${candidate.selection.id}`}
                type="button"
                role="option"
                aria-selected={optionIndex === activeIndex}
                className={optionIndex === activeIndex ? 'agent-context-picker-item active' : 'agent-context-picker-item'}
                onMouseEnter={() => setActiveIndex(optionIndex)}
                onClick={() => props.onSelect(candidate)}
              >
              <span className="agent-context-picker-icon">
                {candidate.selection.kind === 'directory' ? <Folder size={15} /> : <FileText size={15} />}
              </span>
              <span className="agent-context-picker-text">
                <span className="agent-context-picker-label">{candidate.label}</span>
                <span className="agent-context-picker-path">{candidate.path}</span>
              </span>
            </button>
            );
          })
        )}
        {props.hiddenCandidateCount > 0 && (
          <div className="agent-context-picker-more" role="note">
            还有 {props.hiddenCandidateCount} 项未显示，输入关键词缩小范围
          </div>
        )}
      </div>
    </div>
  );
}


function AgentMessageView(props: {
  message: AgentConversationMessage;
  previousUserQuestion?: string;
  isConversationRunning: boolean;
  isBusy: boolean;
  isEditing: boolean;
  onOpenDocument: (documentId: string) => Promise<void>;
  onLoginDocument?: (documentId: string) => Promise<void>;
  onRetry: (question: string) => Promise<void>;
  onBeginEdit: () => void;
  onCancelEdit: () => void;
  onSubmitEdit: (question: string) => Promise<void>;
}): JSX.Element {
  const { message } = props;
  const isPending = message.status === 'pending';
  const canRetry = (message.status === 'failed' || message.status === 'interrupted')
    && Boolean(props.previousUserQuestion);
  const [editDraft, setEditDraft] = useState(message.content);
  const editRef = useRef<HTMLTextAreaElement | null>(null);
  const editDisabled = props.isBusy || props.isConversationRunning;

  useEffect(() => {
    if (props.isEditing) {
      setEditDraft(message.content);
      const element = editRef.current;
      if (element) {
        autoGrowTextarea(element);
        element.focus();
        element.setSelectionRange(element.value.length, element.value.length);
      }
    }
  }, [props.isEditing, message.content]);

  if (message.role === 'user') {
    if (props.isEditing) {
      return (
        <article className={`agent-message user editing ${message.status}`}>
          <div className="agent-message-role">
            <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
            <span>你</span>
          </div>
          <form
            className="agent-message-edit"
            onSubmit={(event) => {
              event.preventDefault();
              void props.onSubmitEdit(editDraft);
            }}
          >
            <textarea
              ref={editRef}
              value={editDraft}
              rows={1}
              aria-label="编辑并重新发送问题"
              onChange={(event) => {
                setEditDraft(event.target.value);
                autoGrowTextarea(event.currentTarget);
              }}
              onKeyDown={(event) => {
                // Ctrl/Cmd+Enter saves and resends, matching the composer's send habit.
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                } else if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  props.onCancelEdit();
                }
              }}
            />
            <div className="agent-message-edit-actions">
              <button type="button" className="agent-message-edit-cancel" onClick={props.onCancelEdit}>
                取消
              </button>
              <button
                type="submit"
                className="primary-button agent-message-edit-save"
                title="保存并重发（Ctrl+Enter）"
                disabled={editDisabled || !editDraft.trim()}
              >
                保存并重发
              </button>
            </div>
          </form>
        </article>
      );
    }
    return (
      <article className={`agent-message user ${message.status}`}>
        <div className="agent-message-role">
          <time dateTime={message.createdAt}>{formatMessageTime(message.createdAt)}</time>
          <span>你</span>
        </div>
        <div className="agent-message-content">{message.content}</div>
        <div className="agent-message-actions user">
          <MessageCopyButton content={message.content} />
          <button
            className="agent-message-action"
            type="button"
            title="编辑并重新发送"
            aria-label="编辑并重新发送"
            disabled={editDisabled}
            onClick={props.onBeginEdit}
          >
            <Pencil size={14} />
          </button>
        </div>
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
          onLoginDocument={props.onLoginDocument}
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
          {isPending && <span className="agent-stream-cursor" aria-hidden="true" />}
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
          {Boolean(props.previousUserQuestion) && (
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

function buildContextCandidates(
  details: ProjectDetails,
  selections: AgentContextSelection[]
): ContextCandidate[] {
  const selected = new Set(selections.map((selection) => `${selection.kind}:${selection.id}`));
  const candidates: ContextCandidate[] = [];
  details.treeNodes.forEach((node) => {
    const key = `directory:${node.id}`;
    if (selected.has(key)) {
      return;
    }
    candidates.push({
      selection: { kind: 'directory', id: node.id },
      label: node.name ?? node.relativePath ?? node.id,
      path: node.relativePath ?? node.name ?? node.id
    });
  });
  details.documents.forEach((document) => {
    const key = `document:${document.id}`;
    if (selected.has(key)) {
      return;
    }
    candidates.push({
      selection: { kind: 'document', id: document.id },
      label: documentDisplayLabel(document),
      path: document.projectRelativePath ?? documentDisplayLabel(document)
    });
  });
  return candidates;
}

function filterContextCandidates(candidates: ContextCandidate[], query: string): ContextCandidate[] {
  // Users habitually type "@keyword" in the search box; the mention trigger
  // itself is never part of a document or directory name, so strip it.
  const normalized = query.trim().replace(/^@+/u, '').toLowerCase();
  return normalized
    ? candidates.filter(
        (candidate) =>
          candidate.label.toLowerCase().includes(normalized) ||
          candidate.path.toLowerCase().includes(normalized)
      )
    : candidates;
}

function documentDisplayLabel(document: DocumentItem): string {
  const relativePath = document.projectRelativePath ?? '';
  const segments = relativePath.split(/[\\/]/u).filter(Boolean);
  return segments[segments.length - 1] ?? relativePath ?? document.id;
}

/** Trim long relative paths to a leading ellipsis so pills/picker rows stay compact. */
function shortenPath(value: string): string {
  const normalized = value.replace(/\\/gu, '/');
  if (normalized.length <= 60) {
    return normalized;
  }
  const segments = normalized.split('/').filter(Boolean);
  if (segments.length <= 2) {
    return `…${normalized.slice(-58)}`;
  }
  return `${segments[0]}/…/${segments[segments.length - 1]}`;
}

/** Grow a composer textarea with its content within a bounded 1–8 line range. */
function autoGrowTextarea(element: HTMLTextAreaElement | null): void {
  if (!element) {
    return;
  }
  element.style.height = 'auto';
  const maxHeight = 200;
  element.style.height = `${Math.min(element.scrollHeight, maxHeight)}px`;
  element.style.overflowY = element.scrollHeight > maxHeight ? 'auto' : 'hidden';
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
  if (isRunning) return '智能体正在查询，可点击停止';
  if (!conversation) return '输入问题，发送时会自动创建会话…（Enter 发送，@ 引用上下文）';
  return '询问当前上下文中的文档…（Enter 发送，Shift+Enter 换行，@ 引用上下文）';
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
