import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';

describe('renderer interaction policy', () => {
  test('uses in-app controls instead of native browser dialogs for business actions', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).not.toContain('window.prompt');
    expect(rendererSource).not.toContain('window.confirm');
    expect(rendererSource).not.toContain('window.alert');
  });

  test('keeps new document dialogs focused on title and location without metadata fields', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const actionDialogFields =
      rendererSource.match(/function renderActionDialogFields[\s\S]*?\n}\n\nfunction actionDialogTitle/)?.[0] ?? '';

    expect(actionDialogFields).toContain("case 'add-local-document'");
    expect(actionDialogFields).toContain("case 'add-online-document'");
    expect(actionDialogFields).not.toContain('<MetadataFields');
    expect(rendererSource).not.toContain('function MetadataFields');
    expect(rendererSource).not.toContain('function parseTags');
  });

  test('removes the native Electron application menu', async () => {
    const mainSource = await readFile('src/main/index.ts', 'utf-8');

    expect(mainSource).toContain('mainWindow.setMenu(null)');
  });

  test('keeps workspace and hotkey configuration inside the settings page', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('function SettingsDialog');
    expect(rendererSource).toContain('acceleratorFromKeyboardEvent');
    expect(rendererSource).toContain('onKeyDown={captureShortcut}');
    expect(rendererSource).toContain('readOnly');
    expect(rendererSource).toContain('工作空间');
    expect(rendererSource).toContain('快捷键');
    expect(rendererSource).not.toContain('sidebar-setting-summary');
    expect(rendererSource).not.toContain('sidebar-setting-action shortcut');
    expect(rendererSource).not.toContain('onUpdateHotkey');
  });

  test('renders modal workflows as accessible keyboard-dismissible dialogs', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('function ModalDialogShell');
    expect(rendererSource).toContain('role="dialog"');
    expect(rendererSource).toContain('aria-modal="true"');
    expect(rendererSource).toContain('aria-labelledby={props.titleId}');
    expect(rendererSource).toContain('onKeyDownCapture={handleKeyDownCapture}');
    expect(rendererSource).toContain("event.key !== 'Escape'");
    expect(rendererSource).toContain('dialogRef.current.contains(document.activeElement)');
    expect(rendererSource).toContain('const MODAL_FOCUSABLE_SELECTOR');
    expect(rendererSource).toContain('function getModalFocusableElements');
    expect(rendererSource).toContain('function trapModalFocus');
    expect(rendererSource).toContain("event.key === 'Tab'");
    expect(rendererSource).toContain('event.shiftKey');
    expect(rendererSource).toContain('focusableElements.at(-1)');
    expect(rendererSource).toContain('tabIndex={-1}');
    expect(rendererSource).toContain('titleId="settings-dialog-title"');
    expect(rendererSource).toContain('titleId="action-dialog-title"');
  });

  test('links modal descriptions and errors to their dialogs', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('describedByIds?: string;');
    expect(rendererSource).toContain('aria-describedby={props.describedByIds}');
    expect(rendererSource).toContain("describedByIds={props.errorMessage ? 'settings-dialog-error' : undefined}");
    expect(rendererSource).toContain('<div className="dialog-error" id="settings-dialog-error" role="alert">');
    expect(rendererSource).toContain("const actionDialogDescriptionId = description ? 'action-dialog-description' : undefined;");
    expect(rendererSource).toContain("const actionDialogErrorId = props.errorMessage ? 'action-dialog-error' : undefined;");
    expect(rendererSource).toContain('const actionDialogDescribedByIds = [actionDialogDescriptionId, actionDialogErrorId]');
    expect(rendererSource).toContain('describedByIds={actionDialogDescribedByIds}');
    expect(rendererSource).toContain('<div className="dialog-description" id="action-dialog-description">');
    expect(rendererSource).toContain('<div className="dialog-error" id="action-dialog-error" role="alert">');
  });

  test('restores focus to the opener when modal dialogs close', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const modalShellBody =
      rendererSource.match(/function ModalDialogShell[\s\S]*?\n}\n\nfunction getModalFocusableElements/)?.[0] ?? '';

    expect(modalShellBody).toContain('previouslyFocusedElementRef');
    expect(modalShellBody).toContain('document.activeElement instanceof HTMLElement');
    expect(modalShellBody).toMatch(/previouslyFocusedElementRef\.current\s*=\s*document\.activeElement/);
    expect(modalShellBody).toContain('return () => {');
    expect(modalShellBody).toContain('previouslyFocusedElementRef.current?.isConnected');
    expect(modalShellBody).toContain('previouslyFocusedElementRef.current.focus()');
  });

  test('moves focus to the first interactive modal control on open', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const modalShellBody =
      rendererSource.match(/function ModalDialogShell[\s\S]*?\n}\n\nfunction getModalFocusableElements/)?.[0] ?? '';

    expect(modalShellBody).toContain('const initialFocusElement = getModalFocusableElements(dialogRef.current)[0];');
    expect(modalShellBody).toContain('if (initialFocusElement) {');
    expect(modalShellBody).toContain('initialFocusElement.focus();');
    expect(modalShellBody).toContain('dialogRef.current.focus();');
  });

  test('renders floating menus with accessible keyboard behavior', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('function closeOpenMenus');
    expect(rendererSource).toContain('function closeMenusOnEscape');
    expect(rendererSource).toContain("window.addEventListener('keydown', closeMenusOnEscape)");
    expect(rendererSource).toContain('role="menu"');
    expect(rendererSource).toContain('role="menuitem"');
    expect(rendererSource).toContain('aria-haspopup="menu"');
    expect(rendererSource).toContain('function focusFirstMenuItem');
    expect(rendererSource).toContain('function focusMenuItem');
    expect(rendererSource).toContain('function runMenuAction');
    expect(rendererSource).toContain('props.onCloseMenu();');
    expect(rendererSource).toContain('onClick={() => runMenuAction(() => props.onOpenDocument(documentId))}');
    expect(rendererSource).toContain('onKeyDown={handleMenuKeyDown}');
    expect(rendererSource).toContain('onKeyDown={handleContextSubmenuKeyDown}');
    expect(rendererSource).toContain("event.key === 'ArrowRight'");
    expect(rendererSource).toContain("event.key === 'ArrowLeft'");
    expect(rendererSource).toContain("event.key === 'ArrowDown'");
    expect(rendererSource).toContain("event.key === 'ArrowUp'");
    expect(rendererSource).toContain("event.key === 'Home'");
    expect(rendererSource).toContain("event.key === 'End'");
    expect(rendererSource).toContain('focusFirstMenuItem(menuRef.current)');
    expect(rendererSource).toContain('ref={menuRef}');
    expect(rendererSource).toContain("querySelectorAll<HTMLElement>(':scope > [role=\"menuitem\"]')");
    expect(styles).toContain('.context-menu button:focus-visible');
    expect(styles).toContain('.context-menu-row:focus-visible');
    expect(styles).toContain('.context-menu-row:focus-within .context-submenu');
  });

  test('saves display mode without forcing a hotkey update when the shortcut is unchanged', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const submitSettingsDialogBody =
      rendererSource.match(/async function submitSettingsDialog[\s\S]*?\n  \}/)?.[0] ?? '';

    expect(submitSettingsDialogBody).toContain('shortcutChanged');
    expect(submitSettingsDialogBody).toContain('shortcut !== settings.hotkey.toggleWindowShortcut');
    expect(submitSettingsDialogBody).toContain('if (shortcutChanged)');
    expect(submitSettingsDialogBody).toContain('projectDocs.updateLayout');
    expect(submitSettingsDialogBody).toContain('...settings.layout');
    expect(submitSettingsDialogBody).not.toContain('...hotkeySettings.layout');
  });

  test('supports keyboard mode switching in the settings segmented control', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const settingsDialogBody =
      rendererSource.match(/function SettingsDialog[\s\S]*?\n}\n\nfunction isModifierOnlyKey/)?.[0] ?? '';

    expect(settingsDialogBody).toContain('normalModeRadioRef');
    expect(settingsDialogBody).toContain('simpleModeRadioRef');
    expect(settingsDialogBody).toContain('function handleLayoutModeRadioKeyDown');
    expect(settingsDialogBody).toContain("event.key === 'ArrowRight'");
    expect(settingsDialogBody).toContain("event.key === 'ArrowDown'");
    expect(settingsDialogBody).toContain("event.key === 'ArrowLeft'");
    expect(settingsDialogBody).toContain("event.key === 'ArrowUp'");
    expect(settingsDialogBody).toContain("event.key === 'Home'");
    expect(settingsDialogBody).toContain("event.key === 'End'");
    expect(settingsDialogBody).toContain('onKeyDown={handleLayoutModeRadioKeyDown}');
    expect(settingsDialogBody).toContain("tabIndex={props.layoutModeDraft === 'normal' ? 0 : -1}");
    expect(settingsDialogBody).toContain("tabIndex={props.layoutModeDraft === 'simple' ? 0 : -1}");
    expect(styles).toContain('.settings-segment:focus-visible');
  });

  test('marks project selection action buttons as non-submit controls', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(projectSelectionBody).toMatch(
      /<button[\s\S]*?className="icon-text-button"[\s\S]*?type="button"[\s\S]*?void props\.onOpenSettings\(\);[\s\S]*?>/
    );
    expect(projectSelectionBody).toContain('ref={createProjectButtonRef}');
    expect(projectSelectionBody).toContain('className="primary-button"');
    expect(projectSelectionBody).toContain('type="button"');
    expect(projectSelectionBody).toContain('onClick={() => void props.onCreateProject()}');
    expect(projectSelectionBody).toContain("className={project.id === props.activeProjectId ? 'project-card active' : 'project-card'}\n              type=\"button\"");
  });

  test('announces the project creation submit state', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(projectSelectionBody).toContain('aria-busy={props.isCreatingProject}');
    expect(projectSelectionBody).toContain("props.isCreatingProject ? '创建中...' : '创建'");
    expect(projectSelectionBody).toContain('role="status"');
    expect(projectSelectionBody).toContain('正在创建项目...');
    expect(styles).toContain('.form-status');
  });

  test('cancels project creation form with Escape when it is not submitting', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(projectSelectionBody).toContain('function handleCreateProjectFormKeyDown');
    expect(projectSelectionBody).toContain("event.key !== 'Escape'");
    expect(projectSelectionBody).toContain('props.isCreatingProject');
    expect(projectSelectionBody).toContain('event.preventDefault();');
    expect(projectSelectionBody).toContain('props.onCancelCreateProject();');
    expect(projectSelectionBody).toContain('onKeyDown={handleCreateProjectFormKeyDown}');
  });

  test('restores focus to the new project button after closing the creation form', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(projectSelectionBody).toContain('createProjectButtonRef');
    expect(projectSelectionBody).toContain('function cancelCreateProjectForm');
    expect(projectSelectionBody).toContain('props.onCancelCreateProject();');
    expect(projectSelectionBody).toContain('createProjectButtonRef.current?.focus();');
    expect(projectSelectionBody).toContain('ref={createProjectButtonRef}');
    expect(projectSelectionBody).toContain('cancelCreateProjectForm();');
    expect(projectSelectionBody).toContain('onClick={cancelCreateProjectForm}');
  });

  test('exposes project creation form expansion to assistive technology', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const projectSelectionBody =
      rendererSource.match(/function ProjectSelection[\s\S]*?\n}\n\nfunction ModalDialogShell/)?.[0] ?? '';

    expect(projectSelectionBody).toContain('const createProjectFormId =');
    expect(projectSelectionBody).toContain("isPanelSurface ? 'project-list-panel-create-project-form' : 'project-page-create-project-form'");
    expect(projectSelectionBody).toContain('aria-expanded={props.isCreateProjectFormOpen}');
    expect(projectSelectionBody).toContain('aria-controls={createProjectFormId}');
    expect(projectSelectionBody).toContain('id={createProjectFormId}');
  });

  test('uses semantic roles for user feedback messages', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('<div className="app-loading" role="status">');
    expect(rendererSource).toContain('<div className="error-banner" role="alert">');
    expect(rendererSource).toContain('<div className="info-banner" role="status">');
    expect(rendererSource).toContain('className="dialog-error"');
    expect(rendererSource).toContain('role="alert"');
    expect(rendererSource).toContain('role="status"');
  });

  test('declares explicit button types for renderer button controls', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const buttonTags = [...rendererSource.matchAll(/<button\b[\s\S]*?>/g)];
    const buttonsWithoutType = buttonTags
      .filter((buttonTag) => !/\btype=/.test(buttonTag[0]))
      .map((buttonTag) => {
        const line = rendererSource.slice(0, buttonTag.index).split(/\r?\n/).length;
        return `${line}: ${buttonTag[0].replace(/\s+/g, ' ')}`;
      });

    expect(buttonsWithoutType).toEqual([]);
  });

  test('keeps a return path when navigating from a project to the project list', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('projectListReturnProjectId');
    expect(rendererSource).toContain('projectListReturnProjectId ?? settings.lastProjectId');
    expect(rendererSource).toContain('openProjectList');
    expect(rendererSource).toContain('onReturnToProject');
    expect(rendererSource).toContain('projects.length === 1 ? projects[0].id : null');
    expect(rendererSource).toContain('aria-label="返回当前项目"');
    expect(rendererSource).toContain('返回');
  });

  test('keeps project list and settings actions only in the left rail', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('className="left-rail"');
    expect(rendererSource).toContain('aria-label="项目列表"');
    expect(rendererSource).toContain('aria-label="设置"');
    expect(rendererSource).not.toContain('SidebarSettingsPanel');
    expect(rendererSource).not.toContain('sidebar-settings');
    expect(rendererSource).not.toContain('sidebar-setting-action');
    expect(styles).not.toContain('.sidebar-settings');
    expect(styles).not.toContain('.sidebar-setting-action');
  });

  test('shares the current project from the project action rail', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('Share2');
    expect(rendererSource).toContain('async function shareCurrentProject');
    expect(rendererSource).toContain('projectDocs.shareProject(activeProject.project.id)');
    expect(rendererSource).toContain('aria-label="分享当前项目"');
    expect(rendererSource).toContain('title="分享当前项目"');
  });

  test('opens documents with the operating system default application', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const mainSource = await readFile('src/main/index.ts', 'utf-8');

    expect(mainSource).toContain('shell.openExternal(document.url)');
    expect(mainSource).toContain('shell.openPath(projectStore.getDocumentAbsolutePath(details, document))');
    expect(rendererSource).not.toContain("if (document.kind === 'online') {\n      await selectDocument(documentId)");
  });

  test('supports multiple opened document tabs with close buttons', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('openDocumentTabIds');
    expect(rendererSource).toContain('activeDocumentTabId');
    expect(rendererSource).toContain('function DocumentTabs');
    expect(rendererSource).toContain('closeDocumentTab');
    expect(rendererSource).toContain('onCloseDocumentTab');
    expect(rendererSource).toContain('closeAllDocumentTabs');
    expect(rendererSource).toContain('closeOtherDocumentTabs');
    expect(rendererSource).toContain('closeDocumentTabsToRight');
    expect(rendererSource).toContain('isDocumentTabBatchMenuOpen');
    expect(rendererSource).toContain('documentTabBatchMenuPosition');
    expect(rendererSource).toContain('onDocumentTabContextMenu');
    expect(rendererSource).toContain('onContextMenu={(event) => props.onDocumentTabContextMenu(event, document.id)}');
    expect(rendererSource).toContain('function handleDocumentTabKeyDown');
    expect(rendererSource).toContain("event.key === 'ArrowRight'");
    expect(rendererSource).toContain("event.key === 'ArrowDown'");
    expect(rendererSource).toContain("event.key === 'ArrowLeft'");
    expect(rendererSource).toContain("event.key === 'ArrowUp'");
    expect(rendererSource).toContain("event.key === 'Home'");
    expect(rendererSource).toContain("event.key === 'End'");
    expect(rendererSource).toContain('onKeyDown={(event) => handleDocumentTabKeyDown(event, document.id)}');
    expect(rendererSource).toContain('function openDocumentTabKeyboardBatchMenu');
    expect(rendererSource).toContain('isKeyboardContextMenuEvent(event)');
    expect(rendererSource).toContain('event.currentTarget.getBoundingClientRect()');
    expect(rendererSource).toContain('props.onDocumentTabContextMenu(contextMenuEvent, documentId)');
    expect(rendererSource).toContain('openDocumentTabKeyboardBatchMenu(event, documentId)');
    expect(rendererSource).toContain('batchMenuRef');
    expect(rendererSource).toContain('focusFirstMenuItem(batchMenuRef.current)');
    expect(rendererSource).toContain('ref={batchMenuRef}');
    expect(rendererSource).toContain('if (focusMenuItem(event))');
    expect(rendererSource).toContain('onKeyDown={handleBatchMenuKeyDown}');
    expect(rendererSource).toContain('tabIndex={isActive ? 0 : -1}');
    expect(rendererSource).toContain('function closeDocumentTabFromButton');
    expect(rendererSource).toContain("const tabStrip = event.currentTarget.closest('.document-tabs-strip');");
    expect(rendererSource).toContain('const nextDocumentId =');
    expect(rendererSource).toContain('props.documents[currentIndex + 1]?.id ?? props.documents[currentIndex - 1]?.id ?? null');
    expect(rendererSource).toContain('void props.onCloseDocumentTab(documentId).finally(() => {');
    expect(rendererSource).toContain("tabStrip?.querySelectorAll<HTMLButtonElement>('.document-tab-main') ?? []");
    expect(rendererSource).toContain('button.dataset.documentId === nextDocumentId');
    expect(rendererSource).toContain('data-document-id={document.id}');
    expect(rendererSource).toContain('onClick={(event) => closeDocumentTabFromButton(event, document.id)}');
    expect(rendererSource).not.toContain('document-tab-batch-button');
    expect(rendererSource).toContain('批量操作');
    expect(rendererSource).toContain('关闭全部');
    expect(rendererSource).toContain('关闭其他');
    expect(rendererSource).toContain('关闭右侧');
    expect(rendererSource).toContain('aria-label={`关闭 ${documentDisplayName(document)}`}');
    expect(styles).toContain('.document-tabs');
    expect(styles).toContain('.document-tabs-strip');
    expect(styles).toContain('flex: 0 0 190px');
    expect(styles).toContain('.document-tab');
    expect(styles).toContain('.document-tab-close');
    expect(styles).toContain('.document-tab-batch-menu');
    expect(styles).not.toContain('.document-tab-batch-button');
  });

  test('requires explicit confirmation context before deleting non-empty directories', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('type DirectoryDeleteSummary');
    expect(rendererSource).toContain('getDirectoryDeleteSummary');
    expect(rendererSource).toContain("openActionDialog({ type: 'delete-directory', directoryId, deleteSummary");
    expect(rendererSource).toContain('!dialog.deleteSummary.isEmpty');
    expect(rendererSource).toContain('childDirectoryCount');
    expect(rendererSource).toContain('documentCount');
    expect(rendererSource).not.toContain('projectDocs.deleteDirectory(projectDetails.project.id, dialog.directoryId, true)');
  });

  test('renames the selected tree item with F2', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('handleRenameShortcut');
    expect(rendererSource).toContain("event.key !== 'F2'");
    expect(rendererSource).toContain('isEditableShortcutTarget(event.target)');
    expect(rendererSource).toContain('selectedDocumentId');
    expect(rendererSource).toContain('void renameDocument(selectedDocumentId)');
    expect(rendererSource).toContain('void renameDirectory(selectedDirectoryId)');
    expect(rendererSource).toContain("window.addEventListener('keydown', handleRenameShortcut)");
  });

  test('supports fast keyboard search focus and clearing', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('searchInputRef');
    expect(rendererSource).toContain('function focusSearchShortcut');
    expect(rendererSource).toContain("event.key.toLocaleLowerCase() !== 'k'");
    expect(rendererSource).toContain('searchInputRef.current?.focus()');
    expect(rendererSource).toContain('searchInputRef.current?.select()');
    expect(rendererSource).toContain('function clearSearch');
    expect(rendererSource).toContain('function handleSearchKeyDown');
    expect(rendererSource).toContain("event.key !== 'Escape'");
    expect(rendererSource).toContain('aria-label="搜索项目文档"');
    expect(rendererSource).toContain('className="search-clear-button"');
    expect(styles).toContain('.search-clear-button');
    expect(styles).toContain('.search-box.searching');
  });

  test('keeps simple-mode tree search active when selecting filtered tree items', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const simpleModeBody = rendererSource.match(/if \(isSimpleMode\) \{[\s\S]*?\n  \}/)?.[0] ?? '';
    const selectDirectoryBody =
      rendererSource.match(/async function selectDirectory\(directoryId: string,[\s\S]*?\n  \}/)?.[0] ?? '';

    expect(rendererSource).toContain('function selectSimpleModeDirectory');
    expect(simpleModeBody).toContain('onSelect={selectSimpleModeDirectory}');
    expect(selectDirectoryBody).toContain('options?: { preserveSearch?: boolean }');
    expect(selectDirectoryBody).toContain('if (!options?.preserveSearch)');
    expect(selectDirectoryBody).toContain("setSearchQuery('')");
    expect(rendererSource).toContain('selectDirectory(directoryId, { preserveSearch: true })');
  });

  test('lets simple-mode search results be collapsed without changing the normal tree expansion state', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const simpleModeBody = rendererSource.match(/if \(isSimpleMode\) \{[\s\S]*?\n  \}/)?.[0] ?? '';
    const toggleSimpleModeDirectoryExpandedBody =
      rendererSource.match(/function toggleSimpleModeDirectoryExpanded\(directoryId: string\): void \{[\s\S]*?\n  \}/)?.[0] ?? '';

    expect(rendererSource).toContain('searchCollapsedDirectoryIds');
    expect(rendererSource).toContain('setSearchCollapsedDirectoryIds');
    expect(rendererSource).toContain('function toggleSimpleModeDirectoryExpanded');
    expect(simpleModeBody).toContain('onToggleExpanded={toggleSimpleModeDirectoryExpanded}');
    expect(simpleModeBody).toContain('searchCollapsedDirectoryIds={searchCollapsedDirectoryIds}');
    expect(toggleSimpleModeDirectoryExpandedBody).toContain('searchQuery.trim()');
    expect(toggleSimpleModeDirectoryExpandedBody).toContain('setSearchCollapsedDirectoryIds');
    expect(toggleSimpleModeDirectoryExpandedBody).toContain('toggleDirectoryExpanded(directoryId)');
  });

  test('uses semantic tree and search result controls', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('role="tree"');
    expect(rendererSource).toContain('aria-label="项目文件树"');
    expect(rendererSource).toContain('role="treeitem"');
    expect(rendererSource).toContain('aria-level={props.level + 1}');
    expect(rendererSource).toContain('aria-expanded={hasChildren ? isExpanded : undefined}');
    expect(rendererSource).toContain('aria-selected={isSelected}');
    expect(rendererSource).toContain('type TreeContextMenuEvent');
    expect(rendererSource).toContain('function isKeyboardContextMenuEvent');
    expect(rendererSource).toContain('function createKeyboardContextMenuEvent');
    expect(rendererSource).toContain('function openKeyboardContextMenu');
    expect(rendererSource).toContain('function focusTreeItem');
    expect(rendererSource).toContain('function handleTreeItemFocusNavigation');
    expect(rendererSource).toContain('function handleDirectoryTreeItemKeyDown');
    expect(rendererSource).toContain('role="group"');
    expect(rendererSource).toContain("event.key === 'ContextMenu'");
    expect(rendererSource).toContain("event.shiftKey && event.key === 'F10'");
    expect(rendererSource).toContain('props.onContextMenu(contextMenuEvent, props.node)');
    expect(rendererSource).toContain('props.onDocumentContextMenu(contextMenuEvent, document)');
    expect(rendererSource).toContain("event.key === 'ArrowRight'");
    expect(rendererSource).toContain("event.key === 'ArrowLeft'");
    expect(rendererSource).toContain("event.key === 'ArrowDown'");
    expect(rendererSource).toContain("event.key === 'ArrowUp'");
    expect(rendererSource).toContain("event.key === 'Home'");
    expect(rendererSource).toContain("event.key === 'End'");
    expect(rendererSource).toContain("querySelectorAll<HTMLButtonElement>('.tree-item-control')");
    expect(rendererSource).toContain("const documentClassName = [");
    expect(rendererSource).toContain('onKeyDown={(event) => handleDocumentTreeItemKeyDown(event, document)}');
    expect(rendererSource).toContain('role="list"');
    expect(rendererSource).toContain('role="listitem"');
    expect(rendererSource).toContain('className="search-result-main"');
    expect(rendererSource).toContain('className="icon-text-button search-result-action"');
    expect(rendererSource).toContain('aria-label={`打开 ${documentDisplayName(document)}`}');
    expect(rendererSource).toContain('title={`打开 ${documentDisplayName(document)}`}');
    expect(rendererSource).not.toContain('className="search-result-item"\n          key={document.id}\n          role="button"');
    expect(styles).toContain('.search-result-main');
    expect(styles).toContain('.search-result-main:focus-visible');
    expect(styles).toContain('.search-result-action');
  });

  test('reveals and temporarily highlights newly added tree items', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('snapshotProjectTree(activeProject)');
    expect(rendererSource).toContain('findTreeAdditions(previousDetails, details)');
    expect(rendererSource).toContain('setRecentlyAddedTreeItems({');
    expect(rendererSource).toContain('additions.directoryIdsToExpand');
    expect(rendererSource).toContain('RECENT_TREE_ITEM_HIGHLIGHT_MS');
    expect(rendererSource).toContain("querySelectorAll<HTMLElement>('[data-tree-item-id]')");
    expect(rendererSource).toContain("scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' })");
    expect(rendererSource).toContain('window.clearTimeout(highlightTimeout)');
    expect(rendererSource).toContain('data-tree-item-kind="directory"');
    expect(rendererSource).toContain('data-tree-item-kind="document"');
    expect(styles).toContain('.tree-node.recently-added');
    expect(styles).toContain('.tree-document.recently-added');
    expect(styles).toContain('.tree-new-badge');
  });

  test('keeps file tree context menus inside the visible viewport', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain('type ContextMenuPosition');
    expect(rendererSource).toContain('function clampContextMenuPosition');
    expect(rendererSource).toContain('function clampDirectoryContextMenuPosition');
    expect(rendererSource).toContain('const menuWidth = 190');
    expect(rendererSource).toContain('const menuHeight = 258');
    expect(rendererSource).toContain('const inlineDirectoryMenuHeight = 357');
    expect(rendererSource).toContain("getContextSubmenuPlacement(position.x) === 'inline'");
    expect(rendererSource).toContain('clampContextMenuPosition(event.clientX, event.clientY)');
    expect(rendererSource).toContain('clampDirectoryContextMenuPosition(event.clientX, event.clientY)');
    expect(rendererSource).toContain('...clampContextMenuPosition(event.clientX, event.clientY)');
    expect(rendererSource).toContain('...clampDirectoryContextMenuPosition(event.clientX, event.clientY)');
    expect(rendererSource).not.toContain("x: event.clientX, y: event.clientY");
  });

  test('keeps nested directory context menus inside narrow simple-mode viewports', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain("type ContextSubmenuPlacement = 'right' | 'left' | 'inline'");
    expect(rendererSource).toContain('function getContextSubmenuPlacement');
    expect(rendererSource).toContain('const submenuGap = 6');
    expect(rendererSource).toContain('menuX + menuWidth * 2 + submenuGap + viewportPadding > window.innerWidth');
    expect(rendererSource).toContain('menuX - submenuWidth - submenuGap < viewportPadding');
    expect(rendererSource).toContain("return 'inline';");
    expect(rendererSource).toContain('getContextSubmenuPlacement(props.state.x)');
    expect(rendererSource).toContain("className={`context-menu submenu-${submenuPlacement}`}");
    expect(styles).toContain('.context-menu.submenu-left .context-submenu');
    expect(styles).toContain('right: calc(100% + 6px);');
    const inlineSubmenuStyles =
      styles.match(/\.context-menu\.submenu-inline \.context-submenu\s*{[\s\S]*?\n}/)?.[0] ?? '';
    expect(inlineSubmenuStyles).toContain('position: static;');
    expect(inlineSubmenuStyles).toContain('display: block;');
  });

  test('supports dropping files, folders, and links onto directory nodes only after confirmation', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain('type DropImportItem');
    expect(rendererSource).toContain('dropTargetDirectoryId');
    expect(rendererSource).toContain('inspectDroppedPath');
    expect(rendererSource).toContain('getPathForFile');
    expect(rendererSource).toContain('onDragOverDirectory');
    expect(rendererSource).toContain('onDropOnDirectory');
    expect(rendererSource).toContain("type: 'confirm-drop-import'");
    expect(rendererSource).toContain('addLocalDocumentByPath');
    expect(rendererSource).toContain('addLocalDirectoryByPath');
    expect(rendererSource).toContain('addRemoteDirectory');
    expect(rendererSource).toContain('addOnlineDocument');
    expect(rendererSource).toContain('将');
    expect(rendererSource).toContain('添加到');
    expect(rendererSource).not.toContain('onDrop={props.onBlankDrop}');
    expect(styles).toContain('.tree-node.drop-target');
    expect(styles).toContain('.tree-node.drop-blocked');
  });

  test('moves project documents between writable directories by internal drag and drop', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');
    const styles = await readFile('src/renderer/src/styles.css', 'utf-8');

    expect(rendererSource).toContain("INTERNAL_DOCUMENT_DRAG_TYPE = 'application/x-projectdocs-document'");
    expect(rendererSource).toContain('projectDocs.moveDocument({');
    expect(rendererSource).toContain("event.dataTransfer.effectAllowed = 'move'");
    expect(rendererSource).toContain("draggable={document.storageType !== 'RemoteFile'}");
    expect(rendererSource).toContain('onDragStartDocument');
    expect(rendererSource).toContain('onDragEndDocument');
    expect(styles).toContain('.tree-document[draggable="true"]');
  });

  test('accepts operating system file drags during dragover before file list is readable', async () => {
    const rendererSource = await readFile('src/renderer/src/main.tsx', 'utf-8');

    expect(rendererSource).toContain("types.includes('Files')");
  });
});
