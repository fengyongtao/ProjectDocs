# Shared layouts

The application has no router-level shared layout component. The main workbench shell is rendered inside the large `App` component. Because that file is over 1000 lines, only the actual normal-mode render branch is included. The standalone simple-mode dock is included in full.

## Main workbench render branch

- Source: `src/renderer/src/main.tsx:1697-2028`
- Purpose: left rail, project sidebar, central document content, inspector, right rail, dialogs, and context menus.

```tsx
  return (
    <div className="app-shell">
      {errorMessage && <div className="error-banner" role="alert">{errorMessage}</div>}
      {projectDocsClient.runtimeMode === 'browser-demo' && (
        <div className="info-banner" role="status">当前是浏览器演示模式：按钮可交互，但本地文件复制和资源管理器打开只在 Electron 客户端中生效。</div>
      )}

      <main className={workbenchClassName} style={workbenchStyle}>
        <aside className="left-rail" aria-label="左侧面板">
          <div className="left-rail-top">
            <button
              className={sidebarOpen ? 'rail-button active' : 'rail-button'}
              type="button"
              title={sidebarOpen ? '最小化目录' : '展开目录'}
              aria-label={sidebarOpen ? '最小化目录' : '展开目录'}
              aria-pressed={sidebarOpen}
              aria-expanded={sidebarOpen}
              aria-controls={SIDEBAR_PANEL_ID}
              onClick={() => setSidebarPanelOpen(!sidebarOpen)}
            >
              <ListTree size={18} />
            </button>
            <button
              className="rail-button"
              type="button"
              title="项目列表"
              aria-label="项目列表"
              onClick={() => {
                void openProjectList();
              }}
            >
              <FolderOpen size={18} />
            </button>
            <button
              className="rail-button"
              type="button"
              title="分享当前项目"
              aria-label="分享当前项目"
              disabled={isSharingProject}
              onClick={() => {
                void shareCurrentProject();
              }}
            >
              <Share2 size={18} />
            </button>
          </div>
          <div className="left-rail-bottom">
            <button
              className="rail-button"
              type="button"
              title="设置"
              aria-label="设置"
              onClick={() => {
                void openSettingsDialog();
              }}
            >
              <Settings size={18} />
            </button>
          </div>
        </aside>

        {sidebarOpen && (
          <>
            <aside id={SIDEBAR_PANEL_ID} className="sidebar">
              <div className="sidebar-header">
                <div className="project-name">{activeProject.project.name}</div>
                <button
                  className="icon-button panel-toggle-button"
                  type="button"
                  title="最小化目录"
                  aria-label="最小化目录"
                  onClick={() => setSidebarPanelOpen(false)}
                >
                  <PanelLeftClose size={16} />
                </button>
              </div>
              <DirectoryTree
                nodes={activeProject.treeNodes}
                documents={activeProject.documents}
                selectedDirectoryId={selectedDirectoryId}
                selectedDocumentId={selectedDocumentId}
                expandedDirectoryIds={expandedDirectoryIds}
                dropTargetDirectoryId={dropTargetDirectoryId}
                draggedDocumentId={draggedDocumentId}
                recentlyAddedDirectoryIds={recentlyAddedTreeItems?.directoryIds ?? EMPTY_TREE_ITEM_IDS}
                recentlyAddedDocumentIds={recentlyAddedTreeItems?.documentIds ?? EMPTY_TREE_ITEM_IDS}
                onSelect={selectDirectory}
                onToggleExpanded={toggleDirectoryExpanded}
                onSelectDocument={selectDocument}
                onOpenDocument={openDocument}
                onContextMenu={(event, node) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setContextMenu({
                    type: 'directory',
                    id: node.id,
                    ...clampDirectoryContextMenuPosition(event.clientX, event.clientY)
                  });
                }}
                onDocumentContextMenu={(event, document) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setContextMenu({
                    type: 'document',
                    id: document.id,
                    ...clampContextMenuPosition(event.clientX, event.clientY)
                  });
                }}
                onBlankContextMenu={(event) => {
                  event.preventDefault();
                  setContextMenu({
                    type: 'directory-root',
                    ...clampContextMenuPosition(event.clientX, event.clientY)
                  });
                }}
                onDragOverDirectory={onDragOverDirectory}
                onDragLeaveDirectory={onDragLeaveDirectory}
                onDropOnDirectory={onDropOnDirectory}
                onDragStartDocument={onDragStartDocument}
                onDragEndDocument={onDragEndDocument}
              />
            </aside>

            <div
              className={isSidebarResizing ? 'sidebar-resizer active' : 'sidebar-resizer'}
              role="separator"
              aria-orientation="vertical"
              aria-label="调整左侧栏宽度"
              aria-valuemin={SIDEBAR_WIDTH_MIN}
              aria-valuemax={SIDEBAR_WIDTH_MAX}
              aria-valuenow={sidebarWidth}
              aria-valuetext={`${sidebarWidth} 像素`}
              tabIndex={0}
              onMouseDown={(event) => {
                event.preventDefault();
                setIsSidebarResizing(true);
              }}
              onDoubleClick={() => {
                setSidebarWidth(DEFAULT_LAYOUT_SETTINGS.sidebarWidth);
                void persistSidebarWidth(DEFAULT_LAYOUT_SETTINGS.sidebarWidth);
              }}
              onKeyDown={resizeSidebarWithKeyboard}
            />
          </>
        )}

        <section className="content-panel">
          {isProjectListOpen ? (
            <ProjectSelection
              surface="panel"
              projects={projects}
              activeProjectId={activeProject.project.id}
              workspacePath={settings.workspacePath}
              errorMessage={errorMessage}
              returnProjectId={activeProjectListReturnProjectId}
              onOpenSettings={openSettingsDialog}
              onReturnToProject={async () => {
                setIsProjectListOpen(false);
              }}
              onCreateProject={startCreateProject}
              isCreateProjectFormOpen={isCreateProjectFormOpen}
              projectNameDraft={projectNameDraft}
              isCreatingProject={isCreatingProject}
              onProjectNameChange={setProjectNameDraft}
              onSubmitCreateProject={submitCreateProject}
              onCancelCreateProject={() => {
                setIsCreateProjectFormOpen(false);
                setProjectNameDraft('');
              }}
              onOpenProject={openProject}
            />
          ) : (
            <>
              {openDocumentTabs.length > 0 && (
                <DocumentTabs
                  documents={openDocumentTabs}
                  activeDocumentId={activeDocumentTabId}
                  isBatchMenuOpen={isDocumentTabBatchMenuOpen}
                  batchMenuPosition={documentTabBatchMenuPosition}
                  onActivateDocumentTab={activateDocumentTab}
                  onCloseDocumentTab={closeDocumentTab}
                  onDocumentTabContextMenu={openDocumentTabBatchMenu}
                  onCloseAllDocumentTabs={closeAllDocumentTabs}
                  onCloseOtherDocumentTabs={closeOtherDocumentTabs}
                  onCloseDocumentTabsToRight={closeDocumentTabsToRight}
                  onCloseBatchMenu={closeDocumentTabBatchMenu}
                />
              )}
              <div className="content-header">
                <div>
                  <div className="section-title">{contentTitle(searchQuery, selectedDocument, selectedDirectory)}</div>
                  <div className="section-subtitle">
                    {contentSubtitle(searchQuery, selectedDocument, selectedDirectory)}
                  </div>
                </div>
                <SearchBox
                  inputRef={searchInputRef}
                  query={searchQuery}
                  aria-label="搜索项目文档"
                  placeholder="搜索文档、标签、备注、路径..."
                  onQueryChange={setSearchQuery}
                  onKeyDown={handleSearchKeyDown}
                  onClear={clearSearch}
                />
              </div>

              {searchQuery ? (
                <SearchResultsList documents={visibleDocuments} onSelect={selectDocument} onOpen={openDocument} />
              ) : (
                <ContentViewer
                  selectedDirectory={selectedDirectory}
                  selectedDocument={selectedDocument}
                  preview={selectedDocumentPreview}
                  isPreviewLoading={isPreviewLoading}
                  documentDetailsOpen={documentDetailsOpen}
                  documents={activeProject.documents}
                  treeNodes={activeProject.treeNodes}
                  onOpenDocument={openDocument}
                  onOpenDocumentInExplorer={openDocumentInExplorer}
                  onToggleFavorite={toggleFavorite}
                  onDocumentDetailsOpenChange={setDocumentDetailsPanelOpen}
                />
              )}
            </>
          )}
        </section>

        {inspectorOpen && (
          <aside id={INSPECTOR_PANEL_ID} className="inspector">
            <div className="panel-title-row">
              <div className="inspector-title">信息栏</div>
              <button
                className="icon-button panel-toggle-button"
                type="button"
                title="最小化信息栏"
                aria-label="最小化信息栏"
                onClick={() => setInspectorPanelOpen(false)}
              >
                <PanelRightClose size={16} />
              </button>
            </div>
            <div className="inspector-block">
              <div className="inspector-title">最近打开</div>
              {recentDocuments.length === 0 ? (
                <div className="empty-hint">暂无记录</div>
              ) : (
                recentDocuments.map((document) => (
                  <button className="recent-item" type="button" key={document.id} onClick={() => void openDocument(document.id)}>
                    <span>{documentDisplayName(document)}</span>
                    <small>{formatDateTime(document.lastOpenedAt)}</small>
                  </button>
                ))
              )}
            </div>
            <div className="inspector-block">
              <div className="inspector-title">当前目录</div>
              <div className="meta-row">
                <span>路径</span>
                <strong>{selectedDirectory?.remotePath ?? selectedDirectory?.relativePath ?? '-'}</strong>
              </div>
              <div className="meta-row">
                <span>文档</span>
                <strong>{visibleDocuments.length}</strong>
              </div>
            </div>
          </aside>
        )}
        <aside className="right-rail" aria-label="右侧面板">
          <button
            className={selectedDocument && documentDetailsOpen ? 'rail-button active' : 'rail-button'}
            type="button"
            disabled={!selectedDocument}
            title={documentDetailsOpen ? '最小化文档详情' : '展开文档详情'}
            aria-label={documentDetailsOpen ? '最小化文档详情' : '展开文档详情'}
            aria-pressed={Boolean(selectedDocument && documentDetailsOpen)}
            aria-expanded={Boolean(selectedDocument && documentDetailsOpen)}
            aria-controls={DOCUMENT_DETAIL_PANEL_ID}
            onClick={() => setDocumentDetailsPanelOpen(!documentDetailsOpen)}
          >
            <FileText size={18} />
          </button>
          <button
            className={inspectorOpen ? 'rail-button active' : 'rail-button'}
            type="button"
            title={inspectorOpen ? '最小化信息栏' : '展开信息栏'}
            aria-label={inspectorOpen ? '最小化信息栏' : '展开信息栏'}
            aria-pressed={inspectorOpen}
            aria-expanded={inspectorOpen}
            aria-controls={INSPECTOR_PANEL_ID}
            onClick={() => setInspectorPanelOpen(!inspectorOpen)}
          >
            <Clock size={18} />
          </button>
        </aside>
      </main>

      {contextMenu && activeProject && (
        <ContextMenu
          state={contextMenu}
          onCreateRootDirectory={createRootDirectory}
          onCreateDirectory={createDirectory}
          onAddLocalDirectory={addLocalDirectory}
          onAddRemoteDirectory={addRemoteDirectory}
          onAddLocalDocument={addLocalDocument}
          onAddOnlineDocument={addOnlineDocument}
          onOpenDirectoryInExplorer={openDirectoryInExplorer}
          onRenameDirectory={renameDirectory}
          onDeleteDirectory={deleteDirectory}
          onOpenDocument={openDocument}
          onOpenDocumentInExplorer={openDocumentInExplorer}
          onRenameDocument={renameDocument}
          onDeleteDocument={deleteDocument}
          onCloseMenu={closeOpenMenus}
        />
      )}
      {actionDialog && (
        <ActionDialog
          state={actionDialog}
          projectDetails={activeProject}
          errorMessage={actionDialogError}
          isSubmitting={isActionDialogSubmitting}
          onChange={updateActionDialogDraft}
          onSubmit={submitActionDialog}
          onCancel={closeActionDialog}
        />
      )}
      {renderSettingsDialog()}
    </div>
  );
}
```

## Simple-mode dock

- Source: `src/renderer/src/dock.tsx`
- Purpose: independent frameless dock window used when the main simple-mode window is collapsed.

```tsx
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
```
