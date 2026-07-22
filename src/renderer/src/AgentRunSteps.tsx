import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  FileSearch,
  FileText,
  LoaderCircle,
  Search,
  Sparkles,
  XCircle
} from 'lucide-react';
import type { AgentMessageStatus, AgentRunStep, AgentRunStepKind, AgentSource } from '../../shared/types';

export function AgentRunSteps(props: {
  steps: AgentRunStep[];
  status: AgentMessageStatus;
}): JSX.Element | null {
  const shouldExpand = props.status === 'pending' || props.status === 'failed' || props.status === 'interrupted';
  const [isExpanded, setIsExpanded] = useState<boolean>(shouldExpand);

  useEffect(() => {
    if (shouldExpand) setIsExpanded(true);
  }, [shouldExpand]);

  if (props.steps.length === 0) return null;

  const completedCount = props.steps.filter((step) => step.status === 'completed').length;
  const totalCount = props.steps.length;

  return (
    <div className={`agent-todo-panel ${props.status}`}>
      <button
        className="agent-todo-header"
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        aria-expanded={isExpanded}
      >
        <span className="agent-todo-title">
          {props.status === 'pending' ? (
            <LoaderCircle className="agent-spin" size={14} />
          ) : (
            <Sparkles size={14} />
          )}
          待办
        </span>
        <span className="agent-todo-progress">
          {completedCount}/{totalCount}
        </span>
        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      {isExpanded && (
        <div className="agent-todo-list">
          {props.steps.map((step, index) => (
            <TodoStepItem
              key={step.id}
              step={step}
              isCurrent={props.status === 'pending' && index === completedCount}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TodoStepItem(props: {
  step: AgentRunStep;
  isCurrent: boolean;
}): JSX.Element {
  const { step, isCurrent } = props;

  return (
    <div className={`agent-todo-item ${step.status} ${isCurrent ? 'current' : ''}`}>
      <span className="agent-todo-checkbox">
        {step.status === 'completed' ? (
          <CheckCircle2 size={14} />
        ) : step.status === 'failed' ? (
          <XCircle size={14} />
        ) : step.status === 'running' ? (
          <LoaderCircle className="agent-spin" size={14} />
        ) : (
          <Circle size={14} />
        )}
      </span>
      <span className="agent-todo-content">
        <span className="agent-todo-text">{step.title}</span>
        {step.detail && <span className="agent-todo-detail">{step.detail}</span>}
      </span>
      {step.completedAt && (
        <span className="agent-todo-duration">{formatStepDuration(step)}</span>
      )}
    </div>
  );
}

// 查看文件记录组件
export function AgentViewedFiles(props: {
  sources: AgentSource[];
  status: AgentMessageStatus;
  onOpenDocument?: (documentId: string) => Promise<void>;
}): JSX.Element | null {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  if (props.sources.length === 0) return null;

  const readSources = props.sources.filter((s) => s.readStatus === 'included');
  const isGenerating = props.status === 'pending';

  return (
    <div className={`agent-files-panel ${props.status}`}>
      <button
        className="agent-files-header"
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        aria-expanded={isExpanded}
      >
        <span className="agent-files-title">
          <FileText size={14} />
          {readSources.length} 个查看文件
        </span>
        {isGenerating && (
          <span className="agent-files-status">
            <LoaderCircle className="agent-spin" size={12} />
            生成中
          </span>
        )}
        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
      </button>
      {isExpanded && (
        <div className="agent-files-list">
          {props.sources.map((source) => (
            <ViewedFileItem
              key={source.documentId}
              source={source}
              onOpenDocument={props.onOpenDocument}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ViewedFileItem(props: {
  source: AgentSource;
  onOpenDocument?: (documentId: string) => Promise<void>;
}): JSX.Element {
  const { source } = props;
  const fileName = source.title || source.projectRelativePath.split('/').pop() || source.projectRelativePath;
  const filePath = source.projectRelativePath;

  async function handleClick(): Promise<void> {
    if (props.onOpenDocument) {
      await props.onOpenDocument(source.documentId);
    }
  }

  return (
    <button
      className={`agent-file-item ${source.readStatus}`}
      type="button"
      onClick={() => void handleClick()}
      title={filePath}
    >
      <span className="agent-file-icon">
        <FileText size={13} />
      </span>
      <span className="agent-file-info">
        <span className="agent-file-name">{fileName}</span>
        <span className="agent-file-path">{filePath}</span>
      </span>
      <span className={`agent-file-status ${source.readStatus}`}>
        {sourceStatusLabel(source.readStatus)}
      </span>
    </button>
  );
}

function sourceStatusLabel(status: AgentSource['readStatus']): string {
  return {
    included: '已读取',
    'metadata-only': '仅元数据',
    'login-required': '需要登录',
    unsupported: '无法提取',
    timeout: '加载超时',
    failed: '读取失败'
  }[status];
}

function formatStepDuration(step: AgentRunStep): string {
  if (!step.completedAt) return step.status === 'running' ? '执行中' : '';
  const startedAt = Date.parse(step.createdAt);
  const completedAt = Date.parse(step.completedAt);
  if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt)) return '';
  const duration = Math.max(0, completedAt - startedAt);
  return duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(1)}s`;
}

// 保留原有的导出以兼容
export function stepKindIcon(kind: AgentRunStepKind): JSX.Element {
  if (kind === 'search') return <Search size={13} />;
  if (kind === 'read') return <FileSearch size={13} />;
  return <Sparkles size={13} />;
}
