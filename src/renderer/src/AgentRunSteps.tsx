import React, { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, FileSearch, LoaderCircle, Search, Sparkles, XCircle } from 'lucide-react';
import type { AgentMessageStatus, AgentRunStep, AgentRunStepKind } from '../../shared/types';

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
  return (
    <details
      className={`agent-run-steps ${props.status}`}
      open={isExpanded}
      onToggle={(event) => setIsExpanded(event.currentTarget.open)}
    >
      <summary>
        <span>
          {props.status === 'pending' ? <LoaderCircle className="agent-spin" size={14} /> : <Sparkles size={14} />}
          执行过程
        </span>
        <span>
          {runStatusLabel(props.status, completedCount, props.steps.length)}
          <ChevronDown size={14} />
        </span>
      </summary>
      <ol className="agent-run-timeline">
        {props.steps.map((step) => (
          <li className={`agent-run-step ${step.status}`} key={step.id}>
            <span className="agent-run-step-icon">{stepKindIcon(step.kind)}</span>
            <span className="agent-run-step-copy">
              <strong>{step.title}</strong>
              {step.detail && <small>{step.detail}</small>}
            </span>
            <span className="agent-run-step-result" title={stepStatusLabel(step.status)}>
              {stepStatusIcon(step.status)}
              {formatStepDuration(step)}
            </span>
          </li>
        ))}
      </ol>
    </details>
  );
}

function stepKindIcon(kind: AgentRunStepKind): JSX.Element {
  if (kind === 'search') return <Search size={13} />;
  if (kind === 'read') return <FileSearch size={13} />;
  return <Sparkles size={13} />;
}

function stepStatusIcon(status: AgentRunStep['status']): JSX.Element {
  if (status === 'running') return <LoaderCircle className="agent-spin" size={13} />;
  if (status === 'failed') return <XCircle size={13} />;
  return <CheckCircle2 size={13} />;
}

function stepStatusLabel(status: AgentRunStep['status']): string {
  return { running: '执行中', completed: '已完成', failed: '失败' }[status];
}

function runStatusLabel(status: AgentMessageStatus, completed: number, total: number): string {
  if (status === 'pending') return `${completed}/${total} · 运行中`;
  if (status === 'failed') return `${completed}/${total} · 失败`;
  if (status === 'cancelled') return `${completed}/${total} · 已停止`;
  if (status === 'interrupted') return `${completed}/${total} · 已中断`;
  return `${completed}/${total}`;
}

function formatStepDuration(step: AgentRunStep): string {
  if (!step.completedAt) return step.status === 'running' ? '执行中' : '';
  const startedAt = Date.parse(step.createdAt);
  const completedAt = Date.parse(step.completedAt);
  if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt)) return '';
  const duration = Math.max(0, completedAt - startedAt);
  return duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(1)}s`;
}
