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
    expect(stepsSource).toContain('执行过程');
    expect(stepsSource).toContain('agent-run-timeline');
    expect(stepsSource).toContain("kind === 'search'");
    expect(stepsSource).toContain("kind === 'read'");
    expect(stepsSource).not.toContain('思维链');
    expect(stepsSource).not.toContain('chain-of-thought');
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
    expect(getLastRule(styles, '.agent-panel-body')).toContain('overflow: hidden');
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
