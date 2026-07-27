import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SimpleModeDockSnapshot } from '../../shared/types';
import './dock.css';

const FALLBACK_SNAPSHOT: SimpleModeDockSnapshot = {
  projectName: null,
  projectLabel: '项目',
  errorMessage: null
};

const HOVER_EXPAND_DELAY_MS = 220;
const DRAG_EXPAND_SUPPRESSION_PX = 3;

const projectDocs = window.projectDocs;

function DockApp(): JSX.Element {
  const [snapshot, setSnapshot] = useState<SimpleModeDockSnapshot>(FALLBACK_SNAPSHOT);
  const hoverExpandTimerRef = useRef<number | null>(null);
  const lastDragScreenYRef = useRef<number | null>(null);
  const dragDistanceRef = useRef<number>(0);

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

  function cancelHoverExpand(): void {
    if (hoverExpandTimerRef.current !== null) {
      window.clearTimeout(hoverExpandTimerRef.current);
      hoverExpandTimerRef.current = null;
    }
  }

  function requestExpand(): void {
    cancelHoverExpand();
    void projectDocs?.requestSimpleModeDockAction('expand');
  }

  function scheduleHoverExpand(): void {
    cancelHoverExpand();
    hoverExpandTimerRef.current = window.setTimeout(() => {
      hoverExpandTimerRef.current = null;
      if (lastDragScreenYRef.current === null) {
        requestExpand();
      }
    }, HOVER_EXPAND_DELAY_MS);
  }

  function beginDockDrag(event: React.PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) {
      return;
    }

    cancelHoverExpand();
    event.preventDefault();
    lastDragScreenYRef.current = event.screenY;
    dragDistanceRef.current = 0;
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
    dragDistanceRef.current += Math.abs(deltaY);
    void projectDocs?.moveSimpleModeDockAlongEdge({ deltaY });
  }

  function endDockDrag(event: React.PointerEvent<HTMLDivElement>): void {
    if (lastDragScreenYRef.current === null) {
      return;
    }

    const wasDragged = dragDistanceRef.current > DRAG_EXPAND_SUPPRESSION_PX;
    lastDragScreenYRef.current = null;
    dragDistanceRef.current = 0;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    if (event.type === 'pointerup' && !wasDragged) {
      requestExpand();
    }
  }

  const title = snapshot.projectName ?? snapshot.projectLabel;

  return (
    <div
      className={snapshot.errorMessage ? 'dock-shell has-error' : 'dock-shell'}
      role="button"
      aria-label={`展开 ${title}`}
      title={`${title}：悬停或点击展开，按住拖动可沿边缘移动`}
      onPointerEnter={scheduleHoverExpand}
      onPointerLeave={cancelHoverExpand}
      onPointerDown={beginDockDrag}
      onPointerMove={moveDockAlongEdge}
      onPointerUp={endDockDrag}
      onPointerCancel={endDockDrag}
      onLostPointerCapture={endDockDrag}
    >
      <div className="dock-grip" aria-hidden="true" />
      {snapshot.errorMessage && (
        <div className="dock-error-dot" title={snapshot.errorMessage} role="status" />
      )}
    </div>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <DockApp />
  </React.StrictMode>
);
