import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

describe('renderer layout policy', () => {
  test('keeps the application shell within the viewport instead of scrolling the whole page', async () => {
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(styles).toContain('html,\nbody,\n#root');
    expect(styles).toMatch(/body\s*{[^}]*overflow:\s*hidden;/s);
    expect(styles).toMatch(/\.app-shell,\n\.project-page\s*{[^}]*height:\s*100%;/s);
    expect(styles).toMatch(/\.app-shell,\n\.project-page\s*{[^}]*min-width:\s*1040px;/s);
    expect(styles).toMatch(/\.workbench\s*{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;/s);
    expect(styles).not.toContain('min-height: calc(100vh');
    expect(styles).not.toContain('min-height: 520px');
  });

  test('keeps right-side panels and actions visible in a non-maximized window', async () => {
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(styles).toContain('--workbench-sidebar-column: max(220px, min(var(--sidebar-width, 286px), 30vw))');
    expect(styles).toContain('--workbench-inspector-column: max(220px, min(286px, 22vw))');
    expect(styles).toContain('--workbench-agent-column: max(300px, min(var(--agent-panel-width, 400px), 40vw))');
    expect(styles).toMatch(/\.workbench\s*{[^}]*minmax\(320px, 1fr\)[^}]*var\(--workbench-inspector-column\)[^}]*48px;/s);
    expect(styles).toMatch(/\.workbench\.agent-open\s*{[^}]*minmax\(280px, 1fr\)[^}]*var\(--workbench-agent-column\)[^}]*48px;/s);
  });

  test('does not render a redundant in-app application title bar', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).not.toContain('className="top-bar"');
    expect(rendererSource).not.toContain('className="app-title"');
    expect(rendererSource).not.toContain('<div className="app-title">项目文档管理</div>');
    expect(styles).not.toContain('.top-bar');
    expect(styles).not.toContain('.app-title');
  });

  test('supports persisted sidebar resizing', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('sidebarWidth');
    expect(rendererSource).toContain('sidebar-resizer');
    expect(rendererSource).toContain('updateLayout');
    expect(styles).toContain('var(--sidebar-width,');
    expect(styles).toContain('.sidebar-resizer');
  });

  test('supports a resizable toggleable agent panel styled like the sidebar', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    // Persisted width plus drag, keyboard and double-click-to-reset affordances.
    expect(rendererSource).toContain('agentPanelWidth');
    expect(rendererSource).toContain('persistAgentPanelWidth');
    expect(rendererSource).toContain('agent-panel-resizer');
    expect(rendererSource).toContain('function resizeAgentPanelWithKeyboard');
    expect(rendererSource).toContain('aria-valuemin={AGENT_PANEL_WIDTH_MIN}');
    expect(rendererSource).toContain('aria-valuemax={AGENT_PANEL_WIDTH_MAX}');
    expect(rendererSource).toContain('aria-valuenow={agentPanelWidth}');
    expect(rendererSource).toContain("'--agent-panel-width': `${agentPanelWidth}px`");
    expect(rendererSource).toContain('setAgentPanelWidth(DEFAULT_LAYOUT_SETTINGS.agentPanelWidth);');
    // Both side rails toggle open/closed from their rail buttons.
    expect(rendererSource).toContain('setSidebarPanelOpen');
    expect(rendererSource).toContain('setIsAgentPanelOpen');
    // The resizers and panel chrome share one visual system.
    expect(styles).toContain('.sidebar-resizer,\n.agent-panel-resizer');
    expect(styles).toMatch(/\.agent-panel-resizer\s*{[^}]*border-left:\s*1px solid var\(--color-border\);/s);
    expect(styles).toMatch(/\.agent-panel\s*{[^}]*background:\s*var\(--color-surface\);[^}]*box-shadow:\s*var\(--shadow-panel\);/s);
    expect(styles).toMatch(/\.agent-panel\s*{[^}]*border-radius:\s*var\(--radius-panel\) 0 0 var\(--radius-panel\);/s);
    expect(styles).toMatch(/\.workbench\.agent-open\s*{[^}]*6px var\(--workbench-agent-column\)/s);
  });

  test('supports collapsible left directory sidebar', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('sidebarOpen');
    expect(rendererSource).toContain('left-rail');
    expect(rendererSource).toContain('left-rail-top');
    expect(rendererSource).toContain('left-rail-bottom');
    expect(rendererSource).toContain('setSidebarPanelOpen');
    expect(rendererSource).toContain('PanelLeftClose');
    expect(styles).toContain('.workbench.sidebar-collapsed');
    expect(styles).toContain('.left-rail');
    expect(styles).toMatch(/\.left-rail-bottom\s*{[^}]*margin-top:\s*auto;/s);
  });

  test('supports a simple tree-only mode that opens files with the system default app', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const dockSource = await readFile('src/renderer/src/dock.tsx', 'utf-8');
    const dockStyles = await readFile('src/renderer/src/dock.css', 'utf-8');

    expect(rendererSource).toContain("settings.layout.mode === 'simple'");
    expect(rendererSource).toContain('className="simple-mode-shell"');
    expect(rendererSource).toContain('className="simple-mode-tree"');
    expect(rendererSource).not.toContain('simple-mode-docked-shell');
    expect(dockSource).toContain("'dock-shell has-error' : 'dock-shell'");
    expect(rendererSource).toContain('onSelectDocument={openDocument}');
    expect(rendererSource).toContain('显示模式');
    expect(rendererSource).toContain('简易模式');
    expect(styles.match(/body\s*{[^}]*}/s)?.[0] ?? '').not.toContain('min-width');
    expect(styles).toContain('.simple-mode-shell');
    expect(styles).toContain('.simple-mode-tree');
    expect(styles).not.toContain('.simple-mode-docked-shell');
    expect(dockStyles).toContain('.dock-shell');
  });

  test('keeps the expanded simple-mode directory tree scrollable inside its panel', async () => {
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const simpleModeTreeStyles = styles.match(/\.simple-mode-tree\s*{[\s\S]*?\n}/)?.[0] ?? '';
    const directoryTreeStyles = styles.match(/\.directory-tree\s*{[\s\S]*?\n}/)?.[0] ?? '';

    expect(simpleModeTreeStyles).toContain('display: flex;');
    expect(simpleModeTreeStyles).toContain('flex-direction: column;');
    expect(simpleModeTreeStyles).toContain('min-height: 0;');
    expect(simpleModeTreeStyles).toContain('overflow: hidden;');
    expect(directoryTreeStyles).toContain('flex: 1 1 auto;');
    expect(directoryTreeStyles).toContain('min-height: 0;');
    expect(directoryTreeStyles).toContain('overflow: auto;');
  });

  test('shows nested tree guides and distinct open and closed folder states', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('className="tree-children" role="group"');
    expect(rendererSource).toContain('isExpanded ? <FolderOpen size={15} /> : <Folder size={15} />');
    expect(styles).toMatch(/\.tree-children\s*{[^}]*margin-left:\s*18px;[^}]*padding-left:\s*10px;/s);
    expect(styles).toContain('.tree-children::before');
    expect(styles).toContain('.tree-children > .tree-branch > .tree-node::before');
    expect(styles).toContain('@media (prefers-reduced-motion: no-preference)');
  });

  test('lets the narrow dock strip slide along its docked edge', async () => {
    const dockStyles = await readFile('src/renderer/src/dock.css', 'utf-8');
    const dockSource = await readFile('src/renderer/src/dock.tsx', 'utf-8');

    expect(dockSource).toContain('function beginDockDrag');
    expect(dockSource).toContain('function moveDockAlongEdge');
    expect(dockSource).toContain('projectDocs?.moveSimpleModeDockAlongEdge({ deltaY })');
    expect(dockSource).toContain("event.currentTarget.setPointerCapture(event.pointerId)");
    expect(dockStyles).not.toContain('-webkit-app-region: drag;');
    expect(dockStyles).toMatch(/\.dock-shell\s*{[^}]*cursor:\s*pointer;/s);
  });

  test('expands the window when the narrow dock strip is hovered or clicked', async () => {
    const dockSource = await readFile('src/renderer/src/dock.tsx', 'utf-8');

    expect(dockSource).toContain('const HOVER_EXPAND_DELAY_MS = 220;');
    expect(dockSource).toContain('function scheduleHoverExpand');
    expect(dockSource).toContain('function cancelHoverExpand');
    expect(dockSource).toContain("projectDocs?.requestSimpleModeDockAction('expand')");
    expect(dockSource).toContain('onPointerEnter={scheduleHoverExpand}');
    expect(dockSource).toContain('onPointerLeave={cancelHoverExpand}');
    expect(dockSource).not.toContain('className="dock-action"');
  });

  test('suppresses hover and click expansion while the dock strip is being dragged', async () => {
    const dockSource = await readFile('src/renderer/src/dock.tsx', 'utf-8');
    const beginDragBody =
      dockSource.match(/function beginDockDrag\(event: React\.PointerEvent<HTMLDivElement>\): void \{[\s\S]*?\n  \}/)?.[0] ?? '';
    const endDragBody =
      dockSource.match(/function endDockDrag\(event: React\.PointerEvent<HTMLDivElement>\): void \{[\s\S]*?\n  \}/)?.[0] ?? '';

    expect(dockSource).toContain('const DRAG_EXPAND_SUPPRESSION_PX = 3;');
    expect(beginDragBody).toContain('cancelHoverExpand();');
    expect(endDragBody).toContain('const wasDragged = dragDistanceRef.current > DRAG_EXPAND_SUPPRESSION_PX;');
    expect(endDragBody).toContain("if (event.type === 'pointerup' && !wasDragged)");
    expect(endDragBody).toContain('requestExpand();');
  });

  test('uses a restrained professional visual system for normal and simple modes', async () => {
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(styles).toContain('--color-bg-app');
    expect(styles).toContain('--color-surface');
    expect(styles).toContain('--color-accent');
    expect(styles).toContain('--shadow-panel');
    expect(styles).toContain('.app-shell::before');
    expect(styles).toMatch(/button:focus-visible,\ninput:focus-visible,\ntextarea:focus-visible,\n\[role="button"\]:focus-visible\s*{[^}]*outline:\s*3px solid rgb\(36 87 214 \/ 22%\);/s);
    expect(styles).toMatch(/\.content-panel\s*{[^}]*background:\s*var\(--color-bg-app\);/s);
    expect(styles).toMatch(/\.sidebar\s*{[^}]*box-shadow:\s*var\(--shadow-panel\);/s);
    expect(styles).toMatch(/\.simple-mode-shell\s*{[^}]*background:\s*var\(--color-bg-app\);/s);
    expect(styles).toMatch(/\.simple-mode-tree\s*{[^}]*background:\s*var\(--color-surface\);/s);
    expect(styles).toMatch(/\.simple-mode-tree \.project-list\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);[^}]*align-content:\s*start;[^}]*overflow-x:\s*hidden;/s);
    expect(styles).not.toContain('.simple-mode-docked-shell');
    expect(styles).toContain('.dock-toggle-button-expanded svg');
    expect(styles).toMatch(/\.tree-node:focus-visible,\n\.tree-document:focus-visible\s*{[^}]*box-shadow:\s*0 0 0 3px rgb\(36 87 214 \/ 14%\);/s);
    expect(styles).toMatch(/\.tree-node\.selected,\n\.tree-document\.selected\s*{[^}]*box-shadow:\s*inset 3px 0 0 var\(--color-accent\);/s);
    expect(styles).toMatch(/\.project-list-panel\s*{[^}]*background:\s*var\(--color-surface\);/s);
    expect(styles).toMatch(/\.project-page > \.project-toolbar\s*{[^}]*width:\s*min\(1180px,\s*calc\(100% - 48px\)\);/s);
    expect(styles).toMatch(/\.project-list\s*{[^}]*width:\s*min\(1180px,\s*calc\(100% - 48px\)\);[^}]*background:\s*transparent;/s);
    expect(styles).toMatch(/\.project-list-panel \.project-list\s*{[^}]*width:\s*auto;[^}]*background:\s*var\(--color-surface\);/s);
    expect(styles).toContain('.project-card::before');
    expect(styles).toContain('.project-card:focus-visible');
    expect(styles).toContain('.project-list > .empty-state');
  });

  test('keeps project switching available inside simple mode', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const simpleModeBody = rendererSource.match(/if \(isSimpleMode\) \{[\s\S]*?\n  \}/)?.[0] ?? '';

    expect(simpleModeBody).toContain('title="项目列表"');
    expect(simpleModeBody).toContain('aria-label="项目列表"');
    expect(simpleModeBody).toContain('setSimpleModeDockedState(true)');
    expect(simpleModeBody).toContain('isProjectListOpen ?');
    expect(simpleModeBody).toContain('<ProjectSelection');
    expect(simpleModeBody).toContain('surface="panel"');
    expect(simpleModeBody).toContain('onReturnToProject={async () => {');
    expect(simpleModeBody).toContain('setIsProjectListOpen(false)');
    expect(simpleModeBody).toContain('<DirectoryTree');
  });

  test('shows search above the simple-mode directory tree', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const simpleModeBody = rendererSource.match(/if \(isSimpleMode\) \{[\s\S]*?\n  \}/)?.[0] ?? '';

    expect(simpleModeBody).toContain('className="simple-mode-tree-search"');
    expect(simpleModeBody).toContain('placeholder="搜索目录或文档..."');
    expect(simpleModeBody).toContain('aria-label="搜索目录或文档"');
    expect(simpleModeBody).toContain('searchQuery={searchQuery}');
    expect(styles).toMatch(/\.simple-mode-tree-search\s*{[^}]*padding:\s*10px 10px 8px;/s);
    expect(styles).toMatch(/\.simple-mode-tree-search \.search-box\s*{[^}]*width:\s*100%;/s);
  });

  test('marks the current project in the project switching list', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(rendererSource).toContain('activeProjectId={activeProject.project.id}');
    expect(rendererSource).toContain('activeProjectId={null}');
    expect(projectSelectionBody).toContain('activeProjectId: string | null;');
    expect(projectSelectionBody).toContain("className={project.id === props.activeProjectId ? 'project-card active' : 'project-card'}");
    expect(projectSelectionBody).toContain("aria-current={project.id === props.activeProjectId ? 'page' : undefined}");
    expect(projectSelectionBody).toContain('project.id === props.activeProjectId &&');
    expect(projectSelectionBody).toContain('className="project-card-status"');
    expect(styles).toContain('.project-card.active');
    expect(styles).toContain('.project-card.active::before');
    expect(styles).toContain('.project-card-status');
  });

  test('gives the standalone project selection page a clear product header', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(projectSelectionBody).toContain('className="project-page-heading"');
    expect(projectSelectionBody).toContain('className="section-title"');
    expect(projectSelectionBody).toContain('className="section-subtitle"');
    expect(styles).toMatch(/\.project-page-heading\s*{[^}]*min-width:\s*0;/s);
    expect(styles).toMatch(/\.project-page-header \.section-title\s*{[^}]*font-size:\s*18px;/s);
  });

  test('uses a compact empty project state instead of a large dashed drop zone', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(projectSelectionBody).toContain('className="project-empty-state"');
    expect(projectSelectionBody).toContain('className="project-empty-icon"');
    expect(projectSelectionBody).toContain('className="project-empty-title"');
    expect(projectSelectionBody).toContain('className="project-empty-path"');
    expect(projectSelectionBody).toContain('className="project-empty-stage-list"');
    expect(projectSelectionBody).toContain('需求');
    expect(projectSelectionBody).toContain('开发');
    expect(projectSelectionBody).toContain('测试');
    expect(projectSelectionBody).toContain('运维');
    expect(styles).toMatch(/\.project-empty-state\s*{[^}]*border:\s*1px solid var\(--color-border\);/s);
    expect(styles).not.toMatch(/\.project-empty-state\s*{[^}]*border:\s*1px dashed/s);
    expect(styles).toMatch(/\.simple-mode-tree \.project-empty-state\s*{[^}]*padding:\s*16px;/s);
  });

  test('lets the standalone empty project page fit the simple-mode window width', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(rendererSource).toContain('compact={isSimpleMode}');
    expect(projectSelectionBody).toContain('compact?: boolean;');
    expect(projectSelectionBody).toContain("'project-page compact-project-page'");
    expect(styles).toMatch(/\.project-page\.compact-project-page\s*{[^}]*min-width:\s*0;/s);
    expect(styles).toMatch(/\.compact-project-page \.project-page-header\s*{[^}]*padding:\s*18px 16px 0;/s);
    expect(styles).toMatch(/\.compact-project-page > \.project-toolbar\s*{[^}]*width:\s*auto;/s);
    expect(styles).toMatch(/\.compact-project-page \.project-list\s*{[^}]*width:\s*auto;[^}]*padding:\s*16px;/s);
  });

  test('uses polished action and recent-item treatments in the right side panels', async () => {
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(styles).toMatch(/\.detail-actions\s*{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/s);
    expect(styles).toMatch(/\.detail-actions \.primary-button\s*{[^}]*grid-column:\s*1 \/ -1;/s);
    expect(styles).toContain('.recent-item:hover');
    expect(styles).toContain('.recent-item:focus-visible');
    expect(styles).toContain('.recent-item span');
  });

  test('respects reduced motion preferences for interaction polish', async () => {
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(styles).toContain('@media (prefers-reduced-motion: reduce)');
    expect(styles).toMatch(/@media \(prefers-reduced-motion:\s*reduce\)\s*{[\s\S]*transition-duration:\s*0\.01ms !important;/s);
    expect(styles).toMatch(/@media \(prefers-reduced-motion:\s*reduce\)\s*{[\s\S]*\.project-card:hover,[\s\S]*\.recent-item:hover[\s\S]*transform:\s*none;/s);
  });

  test('keeps the project list inside the active project shell when opened from the left rail', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const openProjectListBody =
      rendererSource.match(/async function openProjectList\(\): Promise<void> \{[\s\S]*?\n  \}/)?.[0] ?? '';

    expect(rendererSource).toContain('isProjectListOpen');
    expect(openProjectListBody).toContain('setIsProjectListOpen(true)');
    expect(openProjectListBody).not.toContain('setActiveProject(null)');
    expect(rendererSource).toContain('project-list-panel');
    expect(styles).toContain('.project-list-panel');
  });

  test('supports collapsible right-side panels', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('documentDetailsOpen');
    expect(rendererSource).toContain('inspectorOpen');
    expect(rendererSource).toContain('right-rail');
    expect(rendererSource).toContain('setDocumentDetailsPanelOpen');
    expect(rendererSource).toContain('setInspectorPanelOpen');
    expect(styles).toContain('.workbench.inspector-collapsed');
    expect(styles).toContain('.content-viewer.detail-collapsed');
    expect(styles).toContain('.right-rail');
  });

  test('links rail disclosure buttons to their controlled panels', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain("const SIDEBAR_PANEL_ID = 'project-sidebar-panel';");
    expect(rendererSource).toContain("const DOCUMENT_DETAIL_PANEL_ID = 'project-document-detail-panel';");
    expect(rendererSource).toContain("const INSPECTOR_PANEL_ID = 'project-inspector-panel';");
    expect(rendererSource).toContain('aria-controls={SIDEBAR_PANEL_ID}');
    expect(rendererSource).toContain('aria-expanded={sidebarOpen}');
    expect(rendererSource).toContain('id={SIDEBAR_PANEL_ID}');
    expect(rendererSource).toContain('aria-controls={DOCUMENT_DETAIL_PANEL_ID}');
    expect(rendererSource).toContain('aria-expanded={Boolean(selectedDocument && documentDetailsOpen)}');
    expect(rendererSource).toContain('id={DOCUMENT_DETAIL_PANEL_ID}');
    expect(rendererSource).toContain('aria-controls={INSPECTOR_PANEL_ID}');
    expect(rendererSource).toContain('aria-expanded={inspectorOpen}');
    expect(rendererSource).toContain('id={INSPECTOR_PANEL_ID}');
  });

  test('exposes keyboard sidebar resizing range and current value', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('SIDEBAR_WIDTH_MIN');
    expect(rendererSource).toContain('SIDEBAR_WIDTH_MAX');
    expect(rendererSource).toContain('role="separator"');
    expect(rendererSource).toContain('aria-valuemin={SIDEBAR_WIDTH_MIN}');
    expect(rendererSource).toContain('aria-valuemax={SIDEBAR_WIDTH_MAX}');
    expect(rendererSource).toContain('aria-valuenow={sidebarWidth}');
    expect(rendererSource).toContain('aria-valuetext={`${sidebarWidth} 像素`}');
  });

  test('renders authenticated online documents in a native Electron view', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const preloadSource = await readFile('src/preload/index.ts', 'utf-8');
    const onlinePreviewSource = await readFile('src/shared/onlinePreview.ts', 'utf-8');
    const sessionServiceSource = await readFile('src/main/services/onlineDocumentSessionService.ts', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const navigateHandler = mainSource.match(/authWindow\.webContents\.on\('did-navigate'[\s\S]*?\n  \}\);/)?.[0];

    expect(rendererSource).toContain("case 'online-native'");
    expect(rendererSource).not.toContain('<webview');
    expect(rendererSource).toContain('function OnlineDocumentNativeView');
    expect(rendererSource).toContain('showOnlineDocumentView');
    expect(rendererSource).toContain('setOnlineDocumentViewBounds');
    expect(rendererSource).toContain('setOnlineDocumentViewVisible(false)');
    expect(rendererSource).toContain('getBoundingClientRect()');
    expect(mainSource).toContain('WebContentsView');
    expect(mainSource).toContain('showOnlineDocumentView');
    expect(mainSource).toContain('setOnlineDocumentViewBounds');
    expect(mainSource).toContain('hideOnlineDocumentView');
    expect(mainSource).toContain('contentView.addChildView');
    expect(mainSource).toContain('contentView.removeChildView');
    expect(mainSource).toContain('loadOnlineDocumentViewUrlInPlace');
    expect(mainSource).toContain('.loadURL(url)');
    expect(mainSource).toContain('online-document-view:show');
    expect(mainSource).toContain('online-document-view:set-bounds');
    expect(mainSource).toContain('online-document-view:hide');
    expect(onlinePreviewSource).toContain('persist:project-docs-online-docs');
    expect(mainSource).toContain('ONLINE_DOCUMENT_USER_AGENT');
    expect(rendererSource).not.toContain('resolveOnlineDocumentReloadAction');
    expect(rendererSource).not.toContain('webview.loadURL');
    expect(rendererSource).not.toContain("addEventListener('new-window'");
    expect(rendererSource).toContain('onOnlineDocumentWindowOpen');
    expect(rendererSource).toContain('onOnlineDocumentAuthEvent');
    expect(rendererSource).toContain('lastOnlineDocumentAuthEvent');
    expect(rendererSource).toContain('formatOnlineDocumentAuthEvent');
    expect(rendererSource).toContain('online-document-status');
    expect(rendererSource).not.toContain('useRef<Electron.WebviewTag | null>');
    expect(rendererSource).not.toContain('webview.getURL()');
    expect(rendererSource).toContain('onOnlineDocumentReload');
    expect(rendererSource).toContain('setWebviewStatus');
    expect(mainSource).toContain('setWindowOpenHandler');
    expect(mainSource).toContain('createOnlineDocumentAuthWindow');
    expect(mainSource).toContain('shouldOpenOnlineDocumentAuthWindow');
    expect(mainSource).toContain('setUserAgent(ONLINE_DOCUMENT_USER_AGENT)');
    expect(mainSource).toContain('sendOnlineDocumentAuthEvent');
    expect(mainSource).toContain('onlineDocumentSessionService.persist()');
    expect(sessionServiceSource).toContain('session.fromPartition(ONLINE_DOCUMENT_WEBVIEW_PARTITION)');
    expect(sessionServiceSource).toContain('onlineDocumentSession.cookies.flushStore()');
    expect(sessionServiceSource).toContain('onlineDocumentSession.flushStorageData()');
    expect(sessionServiceSource).toContain('onlineDocumentSession.clearStorageData');
    expect(mainSource).toContain('verifyAuthenticationAfterDocumentLoad()');
    expect(mainSource).toContain('verifyLoadedDocument(');
    expect(mainSource).toContain("type: 'auth-session-persisted'");
    expect(navigateHandler).not.toContain('authWindow.close()');
    expect(mainSource).toContain("type: 'auth-window-created'");
    expect(mainSource).toContain("type: 'auth-window-navigated'");
    expect(mainSource).toContain("type: 'auth-window-closed'");
    expect(mainSource).toContain('outlivesOpener: true');
    expect(mainSource).toContain('online-document:open-in-current-view');
    expect(mainSource).toContain('online-document:reload-current-view');
    expect(mainSource).toContain('online-document:auth-event');
    expect(preloadSource).toContain('online-document-view:show');
    expect(preloadSource).toContain('online-document-view:set-bounds');
    expect(preloadSource).toContain('online-document-view:hide');
    expect(preloadSource).toContain('online-document:open-in-current-view');
    expect(preloadSource).toContain('online-document:reload-current-view');
    expect(preloadSource).toContain('online-document:auth-event');
    expect(styles).toContain('.online-document-status');
  });

  test('lets native online document placeholders fill the available preview height', async () => {
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(styles).toMatch(/\.content-viewer\s*{[^}]*height:\s*100%;[^}]*overflow:\s*hidden;/s);
    expect(styles).toMatch(/\.document-preview\s*{[^}]*display:\s*flex;[^}]*height:\s*100%;/s);
    expect(styles).toMatch(/\.online-document-shell\s*{[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*overflow:\s*hidden;/s);
    expect(styles).toMatch(/\.online-document-native-host\s*{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;/s);
    expect(styles).not.toContain('.online-document-webview');
  });

  test('syncs native online document view bounds after load and container resize', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('onlineDocumentShellRef');
    expect(rendererSource).toContain('onlineDocumentHostRef');
    expect(rendererSource).toContain('syncOnlineDocumentViewBounds');
    expect(rendererSource).toContain('new ResizeObserver');
    expect(rendererSource).toContain('observer.observe(host)');
    expect(rendererSource).toContain('window.addEventListener(');
    expect(rendererSource).toContain('setOnlineDocumentViewVisible(false)');
  });

  test('hides native online document views while overlays or simple mode are active', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const mainSource = await readFile('src/main/index.ts', 'utf-8');
    const preloadSource = await readFile('src/preload/index.ts', 'utf-8');
    const typesSource = await readFile('src/shared/types.ts', 'utf-8');
    const clientSource = await readFile('src/renderer/src/projectDocsClient.ts', 'utf-8');

    expect(rendererSource).toContain('isAppOverlayOpen');
    expect(rendererSource).toContain('isSimpleMode');
    expect(rendererSource).toContain('isOnlineNativePreviewActive');
    expect(rendererSource).toContain(
      'setOnlineDocumentViewVisible(\n      isOnlineNativePreviewActive && !isAppOverlayOpen && !isSimpleMode\n    )'
    );
    expect(mainSource).toContain('setOnlineDocumentViewVisible');
    expect(mainSource).toContain('onlineDocumentViewVisibleRequested = visible');
    expect(mainSource).toContain('revealOnlineDocumentViewIfReady(onlineDocumentView)');
    expect(mainSource).toContain('online-document-view:set-visible');
    expect(preloadSource).toContain('online-document-view:set-visible');
    expect(typesSource).toContain('setOnlineDocumentViewVisible');
    expect(clientSource).toContain('setOnlineDocumentViewVisible: async () => undefined');
  });

  test('keeps native online document contents alive when switching tabs', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const mainSource = await readFile('src/main/index.ts', 'utf-8');

    expect(mainSource).not.toContain('view.webContents.reload()');
    expect(mainSource).toContain('onlineDocumentViewUrl === url');
    expect(mainSource).toContain('onlineDocumentViewLoadedTargetUrl === url');
    expect(rendererSource).toContain('void projectDocs.setOnlineDocumentViewVisible(false)');
    expect(rendererSource).not.toContain('return () => {\n      void projectDocs.hideOnlineDocumentView();\n    };');
  });

  test('hides stale native online document content while navigating between tab URLs', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');

    expect(mainSource).toContain('onlineDocumentViewVisibleRequested');
    expect(mainSource).toContain('onlineDocumentViewIsNavigating');
    expect(mainSource).toContain('onlineDocumentViewLoadedTargetUrl');
    expect(mainSource).toContain('function revealOnlineDocumentViewIfReady');
    expect(mainSource).toContain('function loadOnlineDocumentViewUrlInPlace');
    expect(mainSource).toMatch(/view\.setVisible\(false\);[\s\S]*\.loadURL\(url\)/);
    expect(mainSource).toMatch(/onlineDocumentViewLoadedTargetUrl\s*!==\s*onlineDocumentViewUrl/);
  });
});
