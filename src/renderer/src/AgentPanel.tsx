import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Send, Trash2, X } from 'lucide-react';
import type {
  AgentAnswer,
  AgentChatMessage,
  AgentScope,
  AgentScopeType,
  DocumentItem,
  TreeNode
} from '../../shared/types';

interface DisplayMessage extends AgentChatMessage {
  sources?: AgentAnswer['sources'];
  truncated?: boolean;
}

export function AgentPanel(props: {
  selectedDirectory: TreeNode | null;
  selectedDocument: DocumentItem | null;
  isConfigured: boolean;
  onClose: () => void;
  onOpenSettings: () => Promise<void>;
  onAsk: (scope: AgentScope, question: string, history: AgentChatMessage[]) => Promise<AgentAnswer>;
}): JSX.Element {
  const [scopeType, setScopeType] = useState<AgentScopeType>('project');
  const [question, setQuestion] = useState<string>('');
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [isAsking, setIsAsking] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, isAsking]);

  useEffect(() => {
    if (scopeType === 'document' && !props.selectedDocument) {
      setScopeType(props.selectedDirectory ? 'directory' : 'project');
    } else if (scopeType === 'directory' && !props.selectedDirectory) {
      setScopeType('project');
    }
  }, [props.selectedDirectory, props.selectedDocument, scopeType]);

  async function submitQuestion(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const normalizedQuestion = question.trim();
    if (!normalizedQuestion || isAsking) {
      return;
    }

    const scope = createScope(scopeType, props.selectedDirectory, props.selectedDocument);
    const history = messages.map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: 'user', content: normalizedQuestion }]);
    setQuestion('');
    setIsAsking(true);
    setErrorMessage(null);
    try {
      const answer = await props.onAsk(scope, normalizedQuestion, history);
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: answer.content, sources: answer.sources, truncated: answer.truncated }
      ]);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setIsAsking(false);
    }
  }

  return (
    <aside className="agent-panel" aria-label="智能问答">
      <div className="agent-panel-header">
        <div>
          <div className="agent-panel-title">智能问答</div>
          <div className="agent-panel-subtitle">所选内容会发送到已配置的模型 API</div>
        </div>
        <button className="icon-button" type="button" title="关闭智能问答" aria-label="关闭智能问答" onClick={props.onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="agent-scope" role="radiogroup" aria-label="问答范围">
        <ScopeButton active={scopeType === 'project'} label="项目" onClick={() => setScopeType('project')} />
        <ScopeButton
          active={scopeType === 'directory'}
          disabled={!props.selectedDirectory}
          label="目录"
          onClick={() => setScopeType('directory')}
        />
        <ScopeButton
          active={scopeType === 'document'}
          disabled={!props.selectedDocument}
          label="文件"
          onClick={() => setScopeType('document')}
        />
      </div>
      <div className="agent-scope-detail">{scopeDescription(scopeType, props.selectedDirectory, props.selectedDocument)}</div>

      <div className="agent-messages" aria-live="polite">
        {messages.length === 0 ? (
          <div className="agent-empty">
            <strong>可以开始提问</strong>
            <span>例如：总结核心内容、查找某项要求，或者比较目录中的文档差异。</span>
          </div>
        ) : (
          messages.map((message, index) => (
            <div className={`agent-message ${message.role}`} key={`${message.role}-${index}`}>
              <div className="agent-message-role">{message.role === 'user' ? '你' : '项目助手'}</div>
              <div className="agent-message-content">
                {message.role === 'assistant' ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                ) : message.content}
              </div>
              {message.role === 'assistant' && message.sources && message.sources.length > 0 && (
                <details className="agent-sources">
                  <summary>本次使用了 {message.sources.length} 个来源{message.truncated ? '（部分内容已截断）' : ''}</summary>
                  {message.sources.map((source) => (
                    <div key={source.documentId} title={source.reason}>
                      {source.projectRelativePath}{source.contentIncluded ? '' : '（仅元数据）'}
                    </div>
                  ))}
                </details>
              )}
            </div>
          ))
        )}
        {isAsking && <div className="agent-thinking" role="status">正在阅读所选内容并生成回答…</div>}
        <div ref={endRef} />
      </div>

      {errorMessage && <div className="agent-error" role="alert">{errorMessage}</div>}
      {!props.isConfigured && (
        <button className="agent-configure" type="button" onClick={() => void props.onOpenSettings()}>
          先配置大模型 API
        </button>
      )}
      <form className="agent-composer" onSubmit={(event) => void submitQuestion(event)}>
        <textarea
          value={question}
          disabled={!props.isConfigured || isAsking}
          placeholder={props.isConfigured ? '输入关于所选内容的问题…' : '请先配置大模型 API'}
          rows={3}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="agent-composer-actions">
          <button
            className="icon-button"
            type="button"
            title="清空对话"
            aria-label="清空对话"
            disabled={messages.length === 0 || isAsking}
            onClick={() => {
              setMessages([]);
              setErrorMessage(null);
            }}
          >
            <Trash2 size={16} />
          </button>
          <button className="primary-button agent-send" type="submit" disabled={!props.isConfigured || !question.trim() || isAsking}>
            <Send size={15} />
            发送
          </button>
        </div>
      </form>
    </aside>
  );
}

function ScopeButton(props: { active: boolean; disabled?: boolean; label: string; onClick: () => void }): JSX.Element {
  return (
    <button
      className={props.active ? 'agent-scope-button active' : 'agent-scope-button'}
      type="button"
      role="radio"
      aria-checked={props.active}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}

function createScope(
  scopeType: AgentScopeType,
  selectedDirectory: TreeNode | null,
  selectedDocument: DocumentItem | null
): AgentScope {
  if (scopeType === 'document' && selectedDocument) {
    return { type: 'document', documentId: selectedDocument.id };
  }
  if (scopeType === 'directory' && selectedDirectory) {
    return { type: 'directory', directoryId: selectedDirectory.id };
  }
  return { type: 'project' };
}

function scopeDescription(
  scopeType: AgentScopeType,
  selectedDirectory: TreeNode | null,
  selectedDocument: DocumentItem | null
): string {
  if (scopeType === 'document') {
    return selectedDocument ? `当前文件：${selectedDocument.title}` : '请先选择一个文件';
  }
  if (scopeType === 'directory') {
    return selectedDirectory ? `当前目录：${selectedDirectory.relativePath}（含子目录）` : '请先选择一个目录';
  }
  return '当前项目中的全部已登记文档';
}
