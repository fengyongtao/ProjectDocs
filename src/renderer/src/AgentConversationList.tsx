import React, { useMemo, useState } from 'react';
import { Check, Clock3, Edit3, MessageSquareText, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import type { AgentConversationSummary } from '../../shared/types';

export function AgentConversationList(props: {
  id: string;
  conversations: AgentConversationSummary[];
  activeConversationId: string | null;
  isLoading: boolean;
  onCreate: () => Promise<void>;
  onSelect: (id: string) => Promise<void>;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}): JSX.Element {
  const [query, setQuery] = useState<string>('');
  const [editingConversationId, setEditingConversationId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState<string>('');
  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const groups = useMemo(
    () => groupConversations(filterConversations(props.conversations, query)),
    [props.conversations, query]
  );
  const isBusy = props.isLoading || pendingConversationId !== null;

  async function runAction(conversationId: string, action: () => Promise<void>): Promise<boolean> {
    if (isBusy) return false;
    setPendingConversationId(conversationId);
    setActionError(null);
    try {
      await action();
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      setPendingConversationId(null);
    }
  }

  function beginRename(conversation: AgentConversationSummary): void {
    setEditingConversationId(conversation.id);
    setTitleDraft(conversation.title);
    setActionError(null);
  }

  async function submitRename(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const conversationId = editingConversationId;
    const title = titleDraft.trim();
    if (!conversationId || !title) return;
    if (await runAction(conversationId, () => props.onRename(conversationId, title))) {
      setEditingConversationId(null);
      setTitleDraft('');
    }
  }

  async function deleteConversation(conversation: AgentConversationSummary): Promise<void> {
    if (!window.confirm(`确定删除会话“${conversation.title}”吗？删除会话会删除本机记录，且无法撤销。`)) return;
    await runAction(conversation.id, () => props.onDelete(conversation.id));
  }

  return (
    <section id={props.id} className="agent-history" aria-label="历史会话">
      <div className="agent-history-toolbar">
        <label className="agent-history-search">
          <Search size={14} />
          <input
            type="search"
            value={query}
            placeholder="搜索历史会话"
            aria-label="搜索历史会话"
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button
          className="icon-button"
          type="button"
          title="刷新历史会话"
          aria-label="刷新历史会话"
          disabled={isBusy}
          onClick={() => void runAction('__refresh__', props.onRefresh)}
        >
          <RefreshCw className={pendingConversationId === '__refresh__' ? 'agent-spin' : undefined} size={15} />
        </button>
      </div>

      {actionError && <div className="agent-history-error" role="alert">{actionError}</div>}

      <div className="agent-conversation-list">
        {groups.length === 0 ? (
          <div className="agent-history-empty">
            <MessageSquareText size={22} />
            <strong>{query.trim() ? '没有匹配的会话' : '暂无历史会话'}</strong>
            <span>{query.trim() ? '尝试使用其他关键词。' : '新建会话后，查询记录会显示在这里。'}</span>
            {!query.trim() && (
              <button className="primary-button" type="button" disabled={isBusy} onClick={() => void props.onCreate()}>
                <Plus size={15} />
                新建会话
              </button>
            )}
          </div>
        ) : groups.map((group) => (
          <section className="agent-history-group" key={group.label}>
            <h3>{group.label}</h3>
            {group.conversations.map((conversation) => {
              const isActive = conversation.id === props.activeConversationId;
              const isEditing = conversation.id === editingConversationId;
              const isPending = conversation.id === pendingConversationId;
              return (
                <article
                  className={isActive ? 'agent-conversation-item active' : 'agent-conversation-item'}
                  key={conversation.id}
                  aria-busy={isPending}
                >
                  {isEditing ? (
                    <form className="agent-conversation-rename" onSubmit={(event) => void submitRename(event)}>
                      <input
                        autoFocus
                        value={titleDraft}
                        aria-label="会话标题"
                        onChange={(event) => setTitleDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            setEditingConversationId(null);
                            setTitleDraft('');
                          }
                        }}
                      />
                      <button className="icon-button" type="submit" title="保存标题" aria-label="保存标题" disabled={!titleDraft.trim() || isBusy}>
                        <Check size={14} />
                      </button>
                      <button className="icon-button" type="button" title="取消重命名" aria-label="取消重命名" onClick={() => setEditingConversationId(null)}>
                        <X size={14} />
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        className="agent-conversation-main"
                        type="button"
                        aria-current={isActive ? 'true' : undefined}
                        disabled={isBusy && !isPending}
                        onClick={() => void runAction(conversation.id, () => props.onSelect(conversation.id))}
                      >
                        <span className={`agent-conversation-status ${conversation.status}`} aria-hidden="true" />
                        <span className="agent-conversation-copy">
                          <strong title={conversation.title}>{conversation.title}</strong>
                          <small>
                            {conversationContextLabel(conversation)} · {conversation.messageCount} 条消息
                          </small>
                        </span>
                        <time dateTime={conversation.updatedAt}>{formatConversationTime(conversation.updatedAt)}</time>
                      </button>
                      <div className="agent-conversation-actions">
                        <button className="icon-button" type="button" title="重命名会话" aria-label={`重命名 ${conversation.title}`} disabled={isBusy || conversation.status === 'running'} onClick={() => beginRename(conversation)}>
                          <Edit3 size={13} />
                        </button>
                        <button className="icon-button danger" type="button" title="删除会话" aria-label={`删除 ${conversation.title}`} disabled={isBusy || conversation.status === 'running'} onClick={() => void deleteConversation(conversation)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </section>
        ))}
      </div>
      <div className="agent-history-footer">
        <Clock3 size={13} />
        历史记录保存在本机，不会单独缓存原始正文；回答可能包含引用或摘要。删除会话会删除本机记录。
      </div>
    </section>
  );
}

interface ConversationGroup {
  label: string;
  conversations: AgentConversationSummary[];
}

function filterConversations(conversations: AgentConversationSummary[], query: string): AgentConversationSummary[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return [...conversations]
    .filter((conversation) => !normalizedQuery
      || conversation.title.toLocaleLowerCase().includes(normalizedQuery)
      || conversation.lastMessagePreview?.toLocaleLowerCase().includes(normalizedQuery))
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

function groupConversations(conversations: AgentConversationSummary[]): ConversationGroup[] {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const recentStart = todayStart - 6 * 24 * 60 * 60 * 1000;
  const groups: ConversationGroup[] = [
    { label: '今天', conversations: [] },
    { label: '近七天', conversations: [] },
    { label: '更早', conversations: [] }
  ];

  conversations.forEach((conversation) => {
    const updatedAt = Date.parse(conversation.updatedAt);
    if (updatedAt >= todayStart) groups[0].conversations.push(conversation);
    else if (updatedAt >= recentStart) groups[1].conversations.push(conversation);
    else groups[2].conversations.push(conversation);
  });
  return groups.filter((group) => group.conversations.length > 0);
}

function conversationContextLabel(conversation: AgentConversationSummary): string {
  return conversation.contextSelections.length === 0
    ? '整个项目'
    : `${conversation.contextSelections.length} 个上下文`;
}

function formatConversationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const isToday = date.getFullYear() === today.getFullYear()
    && date.getMonth() === today.getMonth()
    && date.getDate() === today.getDate();
  return new Intl.DateTimeFormat('zh-CN', isToday
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: '2-digit', day: '2-digit' }).format(date);
}
