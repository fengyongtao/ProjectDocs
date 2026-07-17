import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChevronRight, FolderOpen, Settings } from 'lucide-react';
import type { SimpleModeDockAction, SimpleModeDockSnapshot } from '../../shared/types';
import './dock.css';

const FALLBACK_SNAPSHOT: SimpleModeDockSnapshot = {
  projectName: null,
  projectLabel: '项目',
  errorMessage: null
};

const projectDocs = window.projectDocs;

function DockApp(): JSX.Element {
  const [snapshot, setSnapshot] = useState<SimpleModeDockSnapshot>(FALLBACK_SNAPSHOT);
  const lastDragScreenYRef = useRef<number | null>(null);
  const shouldIgnoreNextClickRef = useRef<boolean>(false);

  useEffect(() => {
    if (!projectDocs) {
      return undefined;
    }

    let isDisposed = false;
    void projectDocs.getSimpleModeDockSnapshot().then((nextSnapshot) => {
      if (!isDisposed) {
        setSnapshot(nextSnapshot);
      }
    });

    const unsubscribe = projectDocs.onSimpleModeDockSnapshotChange((nextSnapshot) => {
      setSnapshot(nextSnapshot);
    });

    return () => {
      isDisposed = true;
      unsubscribe();
    };
  }, []);

  function requestAction(action: SimpleModeDockAction): void {
    void projectDocs?.requestSimpleModeDockAction(action);
  }

  function stopDockActionPointerEvent(event: React.PointerEvent<HTMLButtonElement>): void {
    event.stopPropagation();
  }

  function requestDockActionFromPointerEvent(
    event: React.PointerEvent<HTMLButtonElement>,
    action: SimpleModeDockAction
  ): void {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    shouldIgnoreNextClickRef.current = true;
    requestAction(action);
  }

  function requestDockActionFromClick(action: SimpleModeDockAction): void {
    if (shouldIgnoreNextClickRef.current) {
      shouldIgnoreNextClickRef.current = false;
      return;
    }

    requestAction(action);
  }

  function beginDockDrag(event: React.PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || isDockActionTarget(event.target)) {
      return;
    }

    event.preventDefault();
    lastDragScreenYRef.current = event.screenY;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDockAlongEdge(event: React.PointerEvent<HTMLDivElement>): void {
    if (lastDragScreenYRef.current === null) {
      return;
    }

    event.preventDefault();
    const deltaY = Math.round(event.screenY - lastDragScreenYRef.current);
    if (deltaY === 0) {
      return;
    }

    lastDragScreenYRef.current = event.screenY;
    void projectDocs?.moveSimpleModeDockAlongEdge({ deltaY });
  }

  function endDockDrag(event: React.PointerEvent<HTMLDivElement>): void {
    if (lastDragScreenYRef.current === null) {
      return;
    }

    lastDragScreenYRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  const title = snapshot.projectName ?? snapshot.projectLabel;

  return (
    <div
      className="dock-shell"
      title={title}
      onPointerDown={beginDockDrag}
      onPointerMove={moveDockAlongEdge}
      onPointerUp={endDockDrag}
      onPointerCancel={endDockDrag}
      onLostPointerCapture={endDockDrag}
    >
      <div className="dock-brand" aria-hidden="true">PD</div>
      <button
        className="dock-action"
        type="button"
        title="展开窗口"
        aria-label="展开窗口"
        onPointerDown={stopDockActionPointerEvent}
        onPointerUp={(event) => requestDockActionFromPointerEvent(event, 'expand')}
        onClick={() => requestDockActionFromClick('expand')}
      >
        <ChevronRight size={18} />
      </button>
      <button
        className="dock-action"
        type="button"
        title="项目列表"
        aria-label="项目列表"
        onPointerDown={stopDockActionPointerEvent}
        onPointerUp={(event) => requestDockActionFromPointerEvent(event, 'openProjectList')}
        onClick={() => requestDockActionFromClick('openProjectList')}
      >
        <FolderOpen size={18} />
      </button>
      <button
        className="dock-action"
        type="button"
        title="设置"
        aria-label="设置"
        onPointerDown={stopDockActionPointerEvent}
        onPointerUp={(event) => requestDockActionFromPointerEvent(event, 'openSettings')}
        onClick={() => requestDockActionFromClick('openSettings')}
      >
        <Settings size={18} />
      </button>
      <div className="dock-project-label" title={title}>
        {snapshot.projectLabel}
      </div>
      {snapshot.errorMessage && (
        <div className="dock-error" title={snapshot.errorMessage} role="status">
          !
        </div>
      )}
    </div>
  );
}

function isDockActionTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest('.dock-action'));
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <DockApp />
  </React.StrictMode>
);
