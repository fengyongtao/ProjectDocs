import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  isAllowedMarkdownHttpUrl,
  NonNavigatingMarkdownLink
} from '../src/renderer/src/AgentPanel';
import { isAgentWorkspaceRequestCurrent } from '../src/renderer/src/main';

describe('agent panel layout policy', () => {
  it('keeps formal conversation state outside the panel component', async () => {
    const source = await readAgentPanel();

    expect(source).toContain('conversations: AgentConversationSummary[];');
    expect(source).toContain('activeConversation: AgentConversation | null;');
    expect(source).toContain('isLoading: boolean;');
    expect(source).toContain('onCreateConversation: () => Promise<void>;');
    expect(source).toContain('onSelectConversation: (id: string) => Promise<void>;');
    expect(source).toContain('onSend: (question: string) => Promise<void>;');
    expect(source).toContain('onCancel: () => Promise<void>;');
    expect(source).not.toContain('const [sessions, setSessions]');
    expect(source).not.toContain('createContextKey(');
    expect(source).not.toContain('props.onAsk(');
  });

  it('uses the active conversation context and falls back to the pending context', async () => {
    const source = await readAgentPanel();

    expect(source).toContain('activeConversation?.contextSelections ?? props.contextSelections');
    expect(source).toContain('resolveContextDocuments(props.projectDetails, effectiveContextSelections)');
    expect(source).toContain('activeConversation?.messages ?? []');
  });

  it('provides editor-style history and new-conversation controls', async () => {
    const panelSource = await readAgentPanel();
    const historySource = await readFile(
      new URL('../src/renderer/src/AgentConversationList.tsx', import.meta.url),
      'utf-8'
    );

    expect(panelSource).toContain('aria-label={isHistoryOpen ? \'返回当前会话\' : \'打开历史会话\'}');
    expect(panelSource).toContain('aria-label="新建会话"');
    expect(panelSource).toContain('<AgentConversationList');
    expect(historySource).toContain('placeholder="搜索历史会话"');
    expect(historySource).toContain('重命名会话');
    expect(historySource).toContain('删除会话');
    expect(historySource).toContain('conversation.lastMessagePreview?.toLocaleLowerCase()');
    expect(historySource).toContain("conversation.status === 'running'");
    expect(historySource).toContain('不会单独缓存原始正文；回答可能包含引用或摘要');
    expect(historySource).toContain('删除会话会删除本机记录');
    expect(historySource).toContain("{ label: '今天', conversations: [] }");
    expect(historySource).toContain("{ label: '近七天', conversations: [] }");
  });

  it('shows observable tool steps without exposing hidden reasoning', async () => {
    const panelSource = await readAgentPanel();
    const stepsSource = await readFile(
      new URL('../src/renderer/src/AgentRunSteps.tsx', import.meta.url),
      'utf-8'
    );

    expect(panelSource).toContain('<AgentRunSteps steps={message.steps} status={message.status} />');
    expect(stepsSource).toContain('待办');
    expect(stepsSource).toContain('agent-todo-panel');
    expect(stepsSource).toContain("kind === 'search'");
    expect(stepsSource).toContain("kind === 'read'");
    expect(stepsSource).not.toContain('思维链');
    expect(stepsSource).not.toContain('chain-of-thought');
  });

  it('provides a Qoder-style composer with an @ context picker, pills, and mode chip', async () => {
    const source = await readAgentPanel();

    // Inline "@" picker: open on mention, fuzzy-filter, and commit into the context.
    expect(source).toContain('function AgentContextPicker');
    expect(source).toContain('buildContextCandidates(props.projectDetails, props.selections)');
    expect(source).toContain('filterContextCandidates(candidates, pickerQuery)');
    expect(source).toContain('/@([^\\s@]*)$/u');
    // Context pills add/remove plus "restore whole project".
    expect(source).toContain('props.onAddContext(candidate.selection)');
    expect(source).toContain('onClick={() => props.onRemoveContext(selection)}');
    expect(source).toContain('恢复整个项目');
    // Auto-growing textarea and the read-only Ask mode chip.
    expect(source).toContain('autoGrowTextarea(props.textareaRef.current)');
    expect(source).toContain('agent-mode-chip');
  });

  it('keeps the composer usable while picking context and lists all candidates', async () => {
    const source = await readAgentPanel();

    // 1) A missing conversation must not lock the composer; sending auto-creates one.
    expect(source).toContain(
      'const composerDisabled = !props.settings.apiKeyConfigured || props.isRunning || props.isBusy;'
    );
    expect(source).not.toContain('!props.activeConversation || props.isRunning');
    expect(source).toContain('输入问题，发送时会自动创建会话');
    // Picker keys stay scoped to the picker so the textarea keeps Enter for sending.
    expect(source).toContain('if (!containerRef.current || !target || !containerRef.current.contains(target))');
    expect(source).toContain("if (event.key === 'Enter' && !event.shiftKey) {");
    // Mention commits strip the "@keyword" trigger and refocus the composer;
    // button-opened commits keep the picker open for multi-add and refocus its search box.
    expect(source).toContain("props.onQuestionChange(props.question.replace(/@[^\\s@]*$/u, ''))");
    expect(source).toContain('props.textareaRef.current?.focus();');
    expect(source).toContain('pickerSearchRef.current?.focus();');

    // 2) A leading "@" typed into the search box never becomes part of the query.
    expect(source).toContain(".replace(/^@+/u, '')");

    // 3) The picker lists far more than the previous 30-row cap and reports what is hidden.
    expect(source).toContain('const MAX_CONTEXT_PICKER_ITEMS = 200;');
    expect(source).not.toContain('.slice(0, 30)');
    expect(source).toContain('hiddenCandidateCount');
    expect(source).toContain('项未显示，输入关键词缩小范围');
  });

  it('supports editing a user message and streaming the assistant reply', async () => {
    const source = await readAgentPanel();

    expect(source).toContain('onEditMessage: (messageId: string, question: string) => Promise<void>;');
    expect(source).toContain('submitEditedMessage');
    expect(source).toContain('await props.onEditMessage(messageId, normalized)');
    expect(source).toContain('setEditingMessageId(null)');
    // Streaming caret while the assistant answer is still pending.
    expect(source).toContain('agent-stream-cursor');
    // "Back to bottom" affordance when the reader scrolls away from the tail.
    expect(source).toContain('agent-scroll-bottom');
    expect(source).toContain('scrollToBottom');
  });

  it('opens the last conversation or auto-creates one when the assistant panel opens', async () => {
    const source = await readMain();

    // A project-scoped guard lands an empty project straight in a fresh chat box.
    expect(source).toContain('const agentAutoCreateProjectRef = useRef<string | null>(null);');
    expect(source).toContain('if (!isAgentPanelOpen)');
    // Only auto-create when there is genuinely no history; never override the
    // context-change state where a conversation list exists but none is active.
    expect(source).toContain('if (agentConversations.length > 0 || activeAgentConversation)');
    expect(source).toContain('void createAgentConversationForCurrentContext();');
    // The guard resets on project switch so returning to an empty project still opens a chat.
    expect(source).toContain('agentAutoCreateProjectRef.current = null;');
  });

  it('renders the context picker as a roomy two-line list with keyboard tracking', async () => {
    const panel = await readAgentPanel();
    const styles = await readStyles();

    // Header hint plus a dedicated scroll region instead of a cramped single row.
    expect(panel).toContain('agent-context-picker-header');
    expect(panel).toContain('agent-context-picker-list');
    // Two-line items: icon chip beside stacked label/path.
    expect(panel).toContain('agent-context-picker-icon');
    expect(panel).toContain('agent-context-picker-text');
    // Arrow-key navigation keeps the active row scrolled into view.
    expect(panel).toContain('scrollIntoView({ block: \'nearest\' })');
    // The list is tall enough to browse comfortably.
    expect(getLastRule(styles, '.agent-context-picker')).toContain('min-height: 240px');
  });

  it('adds keyboard shortcuts and a whole-project quick option for interaction efficiency', async () => {
    const source = await readAgentPanel();

    // Panel-level accelerators: Ctrl/Cmd+L focuses the composer, Ctrl/Cmd+N starts a new chat,
    // and Escape closes the history sidebar without hijacking editable targets.
    expect(source).toContain("key === 'l'");
    expect(source).toContain("key === 'n'");
    expect(source).toContain("event.key === 'Escape' && isHistoryOpen");
    // Arrow-up on an empty composer recalls the previous question (shell-history style).
    expect(source).toContain("event.key === 'ArrowUp'");
    expect(source).toContain('props.onQuestionChange(props.lastUserQuestion)');
    // The "@" picker offers a one-tap whole-project reset as its first row when narrowed.
    expect(source).toContain('showWholeProject');
    expect(source).toContain('props.onResetContext()');
    expect(source).toContain('清除筛选，查询全部文档');
    // Editing a message accepts Ctrl/Cmd+Enter to save and resend.
    expect(source).toContain("event.key === 'Enter' && (event.ctrlKey || event.metaKey)");
    expect(source).toContain('保存并重发（Ctrl+Enter）');
  });

  it('guides login-required sources to log in via the built-in browser preview', async () => {
    const panel = await readAgentPanel();
    const main = await readMain();
    const styles = await readStyles();
    const steps = await readFile(
      new URL('../src/renderer/src/AgentRunSteps.tsx', import.meta.url),
      'utf-8'
    );

    // Clicking a login-required source opens the document inside the app preview.
    expect(steps).toContain("const needsLogin = source.readStatus === 'login-required';");
    expect(steps).toContain('if (needsLogin && props.onLoginDocument)');
    expect(steps).toContain('await props.onLoginDocument(source.documentId);');
    expect(steps).toContain('需要登录：点击在内置浏览器中打开并登录，登录后重新提问');
    expect(steps).toContain('agent-file-login-hint');
    // The prop is threaded panel -> message -> sources, and normal mode wires the
    // in-app preview opener while simple mode (no preview pane) leaves it unset.
    expect(panel).toContain('onLoginDocument?: (documentId: string) => Promise<void>;');
    expect(panel).toContain('onLoginDocument={props.onLoginDocument}');
    expect(main).toContain('onLoginDocument={selectDocument}');
    expect(main.match(/onLoginDocument=\{selectDocument\}/g)).toHaveLength(1);
    expect(styles).toContain('.agent-file-login-hint');
  });

  it('keeps interactive rows keyboard-focusable with visible focus and retry affordances', async () => {
    const styles = await readStyles();
    const steps = await readFile(
      new URL('../src/renderer/src/AgentRunSteps.tsx', import.meta.url),
      'utf-8'
    );
    const list = await readFile(
      new URL('../src/renderer/src/AgentConversationList.tsx', import.meta.url),
      'utf-8'
    );

    // A global focus-visible ring already covers buttons/inputs; rows keep it inside their radius.
    expect(styles).toContain('.agent-context-picker-item:focus-visible');
    expect(styles).toContain('.agent-conversation-main:focus-visible');
    // Failed/interrupted runs show a persistent, clearly-styled retry action.
    expect(styles).toContain('.agent-run-error button');
    // Collapsible step/source panels expose aria-expanded on a real button.
    expect(steps).toContain('aria-expanded={isExpanded}');
    expect(steps).toContain('已完成');
    // The history search box focuses itself when the sidebar opens.
    expect(list).toContain('autoFocus');
    expect(list).toContain("aria-current={isActive ? 'true' : undefined}");
  });

  it('keeps running, cancel, failure, and retry actions visible', async () => {
    const source = await readAgentPanel();

    expect(source).toContain("activeConversation?.status === 'running'");
    expect(source).toContain('await props.onCancel()');
    expect(source).toContain('activeConversation?.status === \'running\' || isSending');
    expect(source).toContain('本轮查询失败');
    expect(source).toContain('retryLastQuestion');
    expect(source).toContain('props.onRetry(props.previousUserQuestion as string)');
    expect(source).toContain('智能体正在查询，可点击停止');
  });

  it('keeps the workbench and agent panel height constrained', async () => {
    const styles = await readStyles();
    expect(styles).toContain('grid-template-rows: minmax(0, 1fr)');
    expect(styles).toContain('.workbench.agent-open');
    expect(styles).toContain('max-height: 100%');
    expect(getLastRule(styles, '.agent-messages-wrap')).toContain('overflow: hidden');
  });

  it('scrolls long conversations without moving the composer out of view', async () => {
    const styles = await readStyles();
    const allMessageRules = getRules(styles, '.agent-messages').join('\n');
    expect(allMessageRules).toContain('flex: 1 1 0');
    expect(allMessageRules).toContain('min-height: 0');
    expect(allMessageRules).toContain('overflow-y: auto');
    expect(allMessageRules).toContain('scrollbar-gutter: stable');

    const composerRules = getRules(styles, '.agent-composer').join('\n');
    expect(composerRules).toContain('flex: 0 0 auto');
  });

  it('keeps history independently scrollable and the narrow panel usable', async () => {
    const styles = await readStyles();
    const historyRule = getLastRule(styles, '.agent-history');
    const listRule = getLastRule(styles, '.agent-conversation-list');

    expect(historyRule).toContain('min-height: 0');
    expect(historyRule).toContain('overflow: hidden');
    expect(listRule).toContain('overflow-y: auto');
    expect(styles).toContain('@media (max-width: 1120px)');
    expect(getRules(styles, '.agent-panel-header').join('\n')).toContain('grid-template-columns: 30px minmax(0, 1fr) auto');
    expect(getRules(styles, '.agent-panel-title').join('\n')).toContain('text-overflow: ellipsis');
  });

  it('contains wide Markdown elements inside an answer', async () => {
    const styles = await readStyles();
    expect(styles).toContain('.agent-message-content pre,');
    expect(styles).toContain('.agent-message-content table');
    expect(styles).toContain('overflow-x: auto');
  });

  it('renders Markdown links as non-navigable text and rejects unsafe URL forms', () => {
    expect(isAllowedMarkdownHttpUrl('https://docs.example.com/page')).toBe(true);
    expect(isAllowedMarkdownHttpUrl('http://docs.example.com/page')).toBe(true);
    expect(isAllowedMarkdownHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedMarkdownHttpUrl('file:///C:/secret.txt')).toBe(false);
    expect(isAllowedMarkdownHttpUrl('../relative.md')).toBe(false);

    const allowedMarkup = renderToStaticMarkup(React.createElement(
      NonNavigatingMarkdownLink,
      { href: 'https://docs.example.com/page' },
      '文档链接'
    ));
    const blockedMarkup = renderToStaticMarkup(React.createElement(
      NonNavigatingMarkdownLink,
      { href: 'javascript:alert(1)' },
      '危险链接'
    ));

    expect(allowedMarkup).toContain('data-markdown-link="http"');
    expect(blockedMarkup).toContain('data-markdown-link="blocked"');
    expect(allowedMarkup).not.toContain('<a');
    expect(allowedMarkup).not.toContain('href=');
    expect(blockedMarkup).not.toContain('<a');
    expect(blockedMarkup).not.toContain('javascript:');
  });

  it('ignores delayed project and conversation responses from an older request epoch', async () => {
    let currentProjectId: string | null = 'project-a';
    let currentEpoch = 0;
    let visibleValue = '';

    async function applyResponse(projectId: string, response: Promise<string>): Promise<void> {
      const request = { projectId, epoch: ++currentEpoch };
      const value = await response;
      if (isAgentWorkspaceRequestCurrent(request, currentProjectId, currentEpoch)) {
        visibleValue = value;
      }
    }

    const slowProject = createDeferred<string>();
    const oldProjectRequest = applyResponse('project-a', slowProject.promise);
    currentProjectId = 'project-b';
    await applyResponse('project-b', Promise.resolve('project-b/latest'));
    slowProject.resolve('project-a/stale');
    await oldProjectRequest;
    expect(visibleValue).toBe('project-b/latest');

    const slowConversation = createDeferred<string>();
    const oldConversationRequest = applyResponse('project-b', slowConversation.promise);
    await applyResponse('project-b', Promise.resolve('conversation-new'));
    slowConversation.resolve('conversation-old');
    await oldConversationRequest;
    expect(visibleValue).toBe('conversation-new');
  });
});

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolvePromise: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve;
  });
  return {
    promise,
    resolve: (value: T) => resolvePromise?.(value)
  };
}

async function readAgentPanel(): Promise<string> {
  return readFile(new URL('../src/renderer/src/AgentPanel.tsx', import.meta.url), 'utf-8');
}

async function readMain(): Promise<string> {
  return readFile(new URL('../src/renderer/src/main.tsx', import.meta.url), 'utf-8');
}

async function readStyles(): Promise<string> {
  return readFile(new URL('../src/renderer/src/styles.css', import.meta.url), 'utf-8');
}

function getRules(styles: string, selector: string): string[] {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...styles.matchAll(new RegExp(`${escapedSelector}\\s*\\{([^}]*)\\}`, 'g'))]
    .map((match) => match[1] ?? '');
}

function getLastRule(styles: string, selector: string): string {
  return getRules(styles, selector).at(-1) ?? '';
}
