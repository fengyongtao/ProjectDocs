import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  ArrowLeft,
  Bot,
  ChevronRight,
  Clock,
  FileText,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  ListTree,
  Maximize2,
  PanelLeftClose,
  PanelRightClose,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Share2,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import type {
  AgentContextSelection,
  AgentConversation,
  AgentConversationMessage,
  AgentConversationSummary,
  AgentProviderType,
  AgentSettings,
  AppLayoutSettings,
  AppLayoutMode,
  DocumentItem,
  DroppedPathInspection,
  OnlineDocumentAuthEvent,
  OnlineDocumentViewBounds,
  ProjectDetails,
  ProjectInfo,
  SimpleModeDockAction,
  SimpleModeDockSnapshotInput,
  TreeNode,
  WorkspaceSettings
} from '../../shared/types';
import type { DocumentPreview } from '../../shared/types';
import { createProjectDocsClient } from './projectDocsClient';
import { AgentPanel, NonNavigatingMarkdownLink } from './AgentPanel';
import { AGENT_PROVIDER_PRESETS } from '../../shared/agentProviders';
import { documentDisplayName, documentStorageDisplayLabel } from './documentDisplay';
import {
  filterDirectoryTreeForSearch,
  resolveDirectoryTreeExpandedIds,
  toggleSearchDirectoryCollapsedIds
} from './directoryTreeSearch';
import {
  compareTreeDirectories,
  compareTreeDocuments,
  findTreeAdditions,
  snapshotProjectTree,
  type TreeItemReference
} from './directoryTreePresentation';
import { acceleratorFromKeyboardEvent } from './shortcutCapture';
import {
  AGENT_PANEL_WIDTH_MAX,
  AGENT_PANEL_WIDTH_MIN,
  DEFAULT_LAYOUT_SETTINGS,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  sanitizeLayoutSettings
} from '../../shared/layoutSettings';
import './styles.css';

type ContextMenuPosition = { x: number; y: number };

type ContextSubmenuPlacement = 'right' | 'left' | 'inline';

type ContextMenuState =
  | ({ type: 'directory'; id: string } & ContextMenuPosition)
  | ({ type: 'directory-root' } & ContextMenuPosition)
  | ({ type: 'document'; id: string } & ContextMenuPosition);

type TreeContextMenuEvent = {
  clientX: number;
  clientY: number;
  preventDefault: () => void;
  stopPropagation: () => void;
};

type ContextMenuTriggerEvent = TreeContextMenuEvent;

type DocumentTabBatchMenuPosition = { x: number; y: number };

type DirectoryDeleteSummary = {
  childDirectoryCount: number;
  documentCount: number;
  isEmpty: boolean;
};

type DropImportItem =
  | { kind: 'local-file'; sourcePath: string; title: string }
  | { kind: 'local-directory'; sourcePath: string; title: string }
  | { kind: 'remote-directory'; sourcePath: string; title: string }
  | { kind: 'online-document'; url: string; title: string };

type MarkdownPreviewMode = 'reading' | 'source';

type ImageNaturalSize = {
  width: number;
  height: number;
};

type RecentlyAddedTreeItems = {
  directoryIds: ReadonlySet<string>;
  documentIds: ReadonlySet<string>;
  primaryItem: TreeItemReference;
};

export interface AgentWorkspaceRequestToken {
  projectId: string;
  epoch: number;
}

export function isAgentWorkspaceRequestCurrent(
  request: AgentWorkspaceRequestToken,
  activeProjectId: string | null,
  currentEpoch: number
): boolean {
  return request.projectId === activeProjectId && request.epoch === currentEpoch;
}

type ActionDialogState =
  | { type: 'create-directory'; directoryId: string | null; name: string }
  | { type: 'rename-directory'; directoryId: string; name: string }
  | { type: 'delete-directory'; directoryId: string; deleteSummary: DirectoryDeleteSummary }
  | { type: 'add-remote-directory'; directoryId: string; name: string; remotePath: string }
  | { type: 'add-local-document'; directoryId: string; title: string }
  | { type: 'add-online-document'; directoryId: string; title: string; url: string }
  | { type: 'confirm-drop-import'; directoryId: string; item: DropImportItem }
  | { type: 'rename-document'; documentId: string; title: string }
  | { type: 'delete-document'; documentId: string };

const MODAL_FOCUSABLE_SELECTOR = [
  'button:not(:disabled)',
  'input:not(:disabled)',
  'textarea:not(:disabled)',
  'select:not(:disabled)',
  'a[href]',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

const SIDEBAR_PANEL_ID = 'project-sidebar-panel';
const DOCUMENT_DETAIL_PANEL_ID = 'project-document-detail-panel';
const INSPECTOR_PANEL_ID = 'project-inspector-panel';
const RECENT_TREE_ITEM_HIGHLIGHT_MS = 3200;
const EMPTY_TREE_ITEM_IDS: ReadonlySet<string> = new Set<string>();
const INTERNAL_DOCUMENT_DRAG_TYPE = 'application/x-projectdocs-document';

const projectDocsClient = createProjectDocsClient(
  typeof window === 'undefined' ? undefined : window.projectDocs
);
const projectDocs = projectDocsClient.api;

function App(): JSX.Element {
  const [settings, setSettings] = useState<WorkspaceSettings>({
    workspacePath: null,
    lastProjectId: null,
    layout: DEFAULT_LAYOUT_SETTINGS,
    hotkey: {
      enabled: true,
      toggleWindowShortcut: 'CommandOrControl+Alt+D'
    }
  });
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectDetails | null>(null);
  const [isSharingProject, setIsSharingProject] = useState<boolean>(false);
  const [projectListReturnProjectId, setProjectListReturnProjectId] = useState<string | null>(null);
  const [isProjectListOpen, setIsProjectListOpen] = useState<boolean>(false);
  const [selectedDirectoryId, setSelectedDirectoryId] = useState<string | null>(null);
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null);
  const [openDocumentTabIds, setOpenDocumentTabIds] = useState<string[]>([]);
  const [documentTabBatchMenuPosition, setDocumentTabBatchMenuPosition] =
    useState<DocumentTabBatchMenuPosition | null>(null);
  const [documentTabBatchMenuDocumentId, setDocumentTabBatchMenuDocumentId] = useState<string | null>(null);
  const [selectedDocumentPreview, setSelectedDocumentPreview] = useState<DocumentPreview | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false);
  const [expandedDirectoryIds, setExpandedDirectoryIds] = useState<Set<string>>(new Set<string>());
  const [recentlyAddedTreeItems, setRecentlyAddedTreeItems] = useState<RecentlyAddedTreeItems | null>(null);
  const [searchCollapsedDirectoryIds, setSearchCollapsedDirectoryIds] = useState<Set<string>>(new Set<string>());
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dropTargetDirectoryId, setDropTargetDirectoryId] = useState<string | null>(null);
  const [draggedDocumentId, setDraggedDocumentId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isCreateProjectFormOpen, setIsCreateProjectFormOpen] = useState<boolean>(false);
  const [projectNameDraft, setProjectNameDraft] = useState<string>('');
  const [isCreatingProject, setIsCreatingProject] = useState<boolean>(false);
  const [actionDialog, setActionDialog] = useState<ActionDialogState | null>(null);
  const [actionDialogError, setActionDialogError] = useState<string | null>(null);
  const [isActionDialogSubmitting, setIsActionDialogSubmitting] = useState<boolean>(false);
  const [isSettingsDialogOpen, setIsSettingsDialogOpen] = useState<boolean>(false);
  const [settingsShortcutDraft, setSettingsShortcutDraft] = useState<string>('CommandOrControl+Alt+D');
  const [settingsLayoutModeDraft, setSettingsLayoutModeDraft] = useState<AppLayoutMode>(DEFAULT_LAYOUT_SETTINGS.mode);
  const [settingsEdgeSnapDraft, setSettingsEdgeSnapDraft] = useState<boolean>(DEFAULT_LAYOUT_SETTINGS.edgeSnapEnabled);
  const [settingsDialogError, setSettingsDialogError] = useState<string | null>(null);
  const [isSettingsDialogSubmitting, setIsSettingsDialogSubmitting] = useState<boolean>(false);
  const [agentSettings, setAgentSettings] = useState<AgentSettings>({
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
    apiKeyConfigured: false
  });
  const [agentProviderDraft, setAgentProviderDraft] = useState<AgentProviderType>('openai');
  const [agentBaseUrlDraft, setAgentBaseUrlDraft] = useState<string>('https://api.openai.com/v1');
  const [agentModelDraft, setAgentModelDraft] = useState<string>('gpt-4.1-mini');
  const [agentApiKeyDraft, setAgentApiKeyDraft] = useState<string>('');
  const [isAgentPanelOpen, setIsAgentPanelOpen] = useState<boolean>(false);
  const [agentContextSelections, setAgentContextSelections] = useState<AgentContextSelection[]>([]);
  const [agentConversations, setAgentConversations] = useState<AgentConversationSummary[]>([]);
  const [activeAgentConversation, setActiveAgentConversation] = useState<AgentConversation | null>(null);
  const [isAgentConversationLoading, setIsAgentConversationLoading] = useState<boolean>(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_LAYOUT_SETTINGS.sidebarWidth);
  const [agentPanelWidth, setAgentPanelWidth] = useState<number>(DEFAULT_LAYOUT_SETTINGS.agentPanelWidth);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(DEFAULT_LAYOUT_SETTINGS.sidebarOpen);
  const [documentDetailsOpen, setDocumentDetailsOpen] = useState<boolean>(
    DEFAULT_LAYOUT_SETTINGS.documentDetailsOpen
  );
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(DEFAULT_LAYOUT_SETTINGS.inspectorOpen);
  const [isSimpleModeDocked, setIsSimpleModeDocked] = useState<boolean>(false);
  const [isSidebarResizing, setIsSidebarResizing] = useState<boolean>(false);
  const [isAgentPanelResizing, setIsAgentPanelResizing] = useState<boolean>(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const dockActionHandlerRef = useRef<(action: SimpleModeDockAction) => void>(() => undefined);
  const activeAgentConversationIdsRef = useRef<Map<string, string>>(new Map<string, string>());
  const agentAutoCreateProjectRef = useRef<string | null>(null);
  const activeProjectIdRef = useRef<string | null>(null);
  const agentWorkspaceRequestEpochRef = useRef<number>(0);
  const isSimpleMode = settings.layout.mode === 'simple';
  const isAppOverlayOpen = Boolean(actionDialog || isSettingsDialogOpen);
  const activeDocumentTabId = selectedDocumentId;
  const isDocumentTabBatchMenuOpen = Boolean(documentTabBatchMenuPosition);
  activeProjectIdRef.current = activeProject?.project.id ?? null;

  useEffect(() => {
    if (!recentlyAddedTreeItems) {
      return;
    }

    const animationFrame = window.requestAnimationFrame(() => {
      const target = recentlyAddedTreeItems.primaryItem;
      const treeItem = Array.from(document.querySelectorAll<HTMLElement>('[data-tree-item-id]')).find(
        (candidate) =>
          candidate.dataset.treeItemId === target.id && candidate.dataset.treeItemKind === target.kind
      );
      treeItem?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
    });
    const highlightTimeout = window.setTimeout(() => {
      setRecentlyAddedTreeItems(null);
    }, RECENT_TREE_ITEM_HIGHLIGHT_MS);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.clearTimeout(highlightTimeout);
    };
  }, [recentlyAddedTreeItems]);

  useEffect(() => {
    void bootstrap();
  }, []);

  useEffect(() => {
    const projectId = activeProject?.project.id;
    // Reset the auto-create guard so returning to a still-empty project can open a fresh chat.
    agentAutoCreateProjectRef.current = null;
    if (!projectId) {
      agentWorkspaceRequestEpochRef.current += 1;
      setAgentConversations([]);
      setActiveAgentConversation(null);
      setIsAgentConversationLoading(false);
      return;
    }
    void loadAgentWorkspace(projectId, activeAgentConversationIdsRef.current.get(projectId));
  }, [activeProject?.project.id]);

  useEffect(() => {
    if (
      !activeProject
      || !activeAgentConversation
      || activeAgentConversation.status !== 'running'
      || isAgentConversationLoading
    ) {
      return;
    }
    const projectId = activeProject.project.id;
    const conversationId = activeAgentConversation.id;
    const request: AgentWorkspaceRequestToken = {
      projectId,
      epoch: agentWorkspaceRequestEpochRef.current
    };
    const timer = window.setInterval(() => {
      void refreshRunningAgentConversation(projectId, conversationId, request);
    }, 900);
    return () => window.clearInterval(timer);
  }, [
    activeAgentConversation?.id,
    activeAgentConversation?.status,
    activeProject?.project.id,
    isAgentConversationLoading
  ]);

  // Opening the assistant should land the user straight in a usable chat box. When the
  // project already has conversations, loadAgentWorkspace has opened the most recent one;
  // here we only cover the "no history at all" case by creating a fresh conversation. We
  // deliberately skip the context-change state (conversations exist but none is active) so
  // switching context still starts a new conversation on the next question.
  useEffect(() => {
    if (!isAgentPanelOpen) {
      return;
    }
    const projectId = activeProject?.project.id;
    if (!projectId || isAgentConversationLoading) {
      return;
    }
    if (agentConversations.length > 0 || activeAgentConversation) {
      return;
    }
    if (agentAutoCreateProjectRef.current === projectId) {
      return;
    }
    agentAutoCreateProjectRef.current = projectId;
    void createAgentConversationForCurrentContext();
  }, [
    isAgentPanelOpen,
    activeProject?.project.id,
    isAgentConversationLoading,
    agentConversations,
    activeAgentConversation
  ]);

  const isOnlineNativePreviewActive =
    !isProjectListOpen &&
    !searchQuery &&
    selectedDocumentId !== null &&
    !isPreviewLoading &&
    selectedDocumentPreview?.kind === 'online-native';

  useEffect(() => {
    void projectDocs.setOnlineDocumentViewVisible(
      isOnlineNativePreviewActive && !isAppOverlayOpen && !isSimpleMode
    );
  }, [isOnlineNativePreviewActive, isAppOverlayOpen, isSimpleMode]);

  useEffect(() => {
    return projectDocs.onSimpleModeDockStateChange((docked) => {
      setIsSimpleModeDocked(docked);
      if (docked) {
        setIsProjectListOpen(false);
        closeOpenMenus();
      }
    });
  }, []);

  useEffect(() => {
    return projectDocs.onSimpleModeDockAction((action) => {
      dockActionHandlerRef.current(action);
    });
  }, []);

  useEffect(() => {
    return projectDocs.onAgentConversationUpdate((event) => {
      const incoming = event.conversation;
      if (incoming.projectId !== activeProjectIdRef.current) {
        return;
      }
      setActiveAgentConversation((current) =>
        current && current.id === incoming.id ? incoming : current
      );
    });
  }, []);

  useEffect(() => {
    setSearchCollapsedDirectoryIds(new Set<string>());
  }, [searchQuery]);

  useEffect(() => {
    const snapshot: SimpleModeDockSnapshotInput = {
      projectName: activeProject?.project.name ?? null,
      errorMessage
    };
    void projectDocs.updateSimpleModeDockSnapshot(snapshot);
  }, [activeProject?.project.name, errorMessage]);

  useEffect(() => {
    if (!isSimpleMode) {
      setIsSimpleModeDocked(false);
    }
  }, [isSimpleMode]);

  useEffect(() => {
    window.addEventListener('click', closeOpenMenus);
    return () => window.removeEventListener('click', closeOpenMenus);
  }, []);

  useEffect(() => {
    function closeMenusOnEscape(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || isAppOverlayOpen) {
        return;
      }
      if (!contextMenu && !isDocumentTabBatchMenuOpen) {
        return;
      }

      event.preventDefault();
      closeOpenMenus();
    }

    window.addEventListener('keydown', closeMenusOnEscape);
    return () => window.removeEventListener('keydown', closeMenusOnEscape);
  }, [contextMenu, isAppOverlayOpen, isDocumentTabBatchMenuOpen]);

  useEffect(() => {
    function handleRenameShortcut(event: KeyboardEvent): void {
      if (event.key !== 'F2' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      if (isAppOverlayOpen || isEditableShortcutTarget(event.target)) {
        return;
      }
      if (!selectedDocumentId && !selectedDirectoryId) {
        return;
      }

      event.preventDefault();
      closeOpenMenus();
      if (selectedDocumentId) {
        void renameDocument(selectedDocumentId);
        return;
      }
      if (selectedDirectoryId) {
        void renameDirectory(selectedDirectoryId);
      }
    }

    window.addEventListener('keydown', handleRenameShortcut);
    return () => window.removeEventListener('keydown', handleRenameShortcut);
  }, [activeProject, isAppOverlayOpen, selectedDirectoryId, selectedDocumentId]);

  useEffect(() => {
    function focusSearchShortcut(event: KeyboardEvent): void {
      if (event.key.toLocaleLowerCase() !== 'k' || event.altKey || event.shiftKey || (!event.ctrlKey && !event.metaKey)) {
        return;
      }
      if (isAppOverlayOpen || !activeProject) {
        return;
      }

      event.preventDefault();
      closeOpenMenus();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }

    window.addEventListener('keydown', focusSearchShortcut);
    return () => window.removeEventListener('keydown', focusSearchShortcut);
  }, [activeProject, isAppOverlayOpen]);

  useEffect(() => {
    if (!isSidebarResizing) {
      return;
    }

    document.body.classList.add('sidebar-resizing');

    const updateSidebarWidth = (clientX: number): number => {
      const nextWidth = sanitizeLayoutSettings({ sidebarWidth: clientX }).sidebarWidth;
      setSidebarWidth(nextWidth);
      return nextWidth;
    };

    const handleMouseMove = (event: MouseEvent): void => {
      updateSidebarWidth(event.clientX);
    };

    const handleMouseUp = (event: MouseEvent): void => {
      const nextWidth = updateSidebarWidth(event.clientX);
      setIsSidebarResizing(false);
      void persistSidebarWidth(nextWidth);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp, { once: true });

    return () => {
      document.body.classList.remove('sidebar-resizing');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isSidebarResizing]);

  useEffect(() => {
    if (!isAgentPanelResizing) {
      return;
    }

    document.body.classList.add('sidebar-resizing');

    // 智能问答面板靠右：宽度 = 窗口右缘到指针的距离，再扣去 48px 右侧工具栏。
    const updateAgentPanelWidth = (clientX: number): number => {
      const nextWidth = sanitizeLayoutSettings({
        agentPanelWidth: window.innerWidth - clientX - 48
      }).agentPanelWidth;
      setAgentPanelWidth(nextWidth);
      return nextWidth;
    };

    const handleMouseMove = (event: MouseEvent): void => {
      updateAgentPanelWidth(event.clientX);
    };

    const handleMouseUp = (event: MouseEvent): void => {
      const nextWidth = updateAgentPanelWidth(event.clientX);
      setIsAgentPanelResizing(false);
      void persistAgentPanelWidth(nextWidth);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp, { once: true });

    return () => {
      document.body.classList.remove('sidebar-resizing');
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isAgentPanelResizing]);

  function applySettings(nextSettings: WorkspaceSettings): void {
    const nextLayout = sanitizeLayoutSettings(nextSettings.layout);
    setSettings({ ...nextSettings, layout: nextLayout });
    setSidebarWidth(nextLayout.sidebarWidth);
    setAgentPanelWidth(nextLayout.agentPanelWidth);
    setSidebarOpen(nextLayout.sidebarOpen);
    setDocumentDetailsOpen(nextLayout.documentDetailsOpen);
    setInspectorOpen(nextLayout.inspectorOpen);
  }

  async function bootstrap(): Promise<void> {
    setIsLoading(true);
    try {
      const nextSettings = await projectDocs.getSettings();
      const nextAgentSettings = await projectDocs.getAgentSettings();
      applySettings(nextSettings);
      applyAgentSettings(nextAgentSettings);
      setSettingsShortcutDraft(nextSettings.hotkey.toggleWindowShortcut);

      if (nextSettings.workspacePath) {
        const nextProjects = await projectDocs.listProjects(nextSettings.workspacePath);
        setProjects(nextProjects);

        const lastProjectExists = nextProjects.some((project) => project.id === nextSettings.lastProjectId);
        if (nextSettings.lastProjectId && lastProjectExists) {
          await openProject(nextSettings.lastProjectId);
        }
      }
    } catch (error) {
      showError(error);
    } finally {
      setIsLoading(false);
    }
  }

  async function chooseWorkspace(): Promise<WorkspaceSettings | null> {
    try {
      const nextSettings = await projectDocs.chooseWorkspace();
      applySettings(nextSettings);
      setActiveProject(null);
      setProjectListReturnProjectId(null);
      setIsProjectListOpen(false);
      setSelectedDirectoryId(null);
      setSelectedDocumentId(null);
      setSelectedDocumentPreview(null);
      setOpenDocumentTabIds([]);
      agentWorkspaceRequestEpochRef.current += 1;
      setAgentConversations([]);
      setActiveAgentConversation(null);
      setIsAgentConversationLoading(false);
      setAgentContextSelections([]);
      setIsCreateProjectFormOpen(false);
      setProjectNameDraft('');

      if (nextSettings.workspacePath) {
        setProjects(await projectDocs.listProjects(nextSettings.workspacePath));
      } else {
        setProjects([]);
      }
      return nextSettings;
    } catch (error) {
      showError(error);
      return null;
    }
  }

  async function setSimpleModeDockedState(nextDocked: boolean): Promise<void> {
    if (!isSimpleMode || isSimpleModeDocked === nextDocked) {
      return;
    }

    if (projectDocsClient.runtimeMode === 'electron') {
      await projectDocs.setSimpleModeDocked(nextDocked);
      return;
    }

    setIsSimpleModeDocked(nextDocked);
  }

  async function ensureSimpleModeExpanded(): Promise<void> {
    if (!isSimpleModeDocked) {
      return;
    }

    await setSimpleModeDockedState(false);
  }

  async function openSettingsDialog(): Promise<void> {
    await ensureSimpleModeExpanded();
    setSettingsShortcutDraft(settings.hotkey.toggleWindowShortcut);
    setSettingsLayoutModeDraft(settings.layout.mode);
    setSettingsEdgeSnapDraft(settings.layout.edgeSnapEnabled);
    setAgentProviderDraft(agentSettings.provider);
    setAgentBaseUrlDraft(agentSettings.baseUrl);
    setAgentModelDraft(agentSettings.model);
    setAgentApiKeyDraft('');
    setSettingsDialogError(null);
    setIsSettingsDialogOpen(true);
  }

  function closeSettingsDialog(): void {
    if (isSettingsDialogSubmitting) {
      return;
    }
    setIsSettingsDialogOpen(false);
    setSettingsDialogError(null);
    setSettingsShortcutDraft(settings.hotkey.toggleWindowShortcut);
    setSettingsLayoutModeDraft(settings.layout.mode);
    setSettingsEdgeSnapDraft(settings.layout.edgeSnapEnabled);
    setAgentProviderDraft(agentSettings.provider);
    setAgentBaseUrlDraft(agentSettings.baseUrl);
    setAgentModelDraft(agentSettings.model);
    setAgentApiKeyDraft('');
  }

  async function chooseWorkspaceFromSettings(): Promise<void> {
    setSettingsDialogError(null);
    const nextSettings = await chooseWorkspace();
    if (nextSettings) {
      setSettingsShortcutDraft(nextSettings.hotkey.toggleWindowShortcut);
    }
  }

  async function submitSettingsDialog(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const shortcut = settingsShortcutDraft.trim();
    if (!shortcut) {
      setSettingsDialogError('快捷键不能为空');
      return;
    }

    setIsSettingsDialogSubmitting(true);
    setSettingsDialogError(null);
    try {
      const shortcutChanged = shortcut !== settings.hotkey.toggleWindowShortcut;
      if (shortcutChanged) {
        await projectDocs.updateHotkey({
          enabled: true,
          toggleWindowShortcut: shortcut
        });
      }
      const nextSettings = await projectDocs.updateLayout(
        sanitizeLayoutSettings({
          ...settings.layout,
          mode: settingsLayoutModeDraft,
          edgeSnapEnabled: settingsEdgeSnapDraft
        })
      );
      const nextAgentSettings = await projectDocs.updateAgentSettings({
        provider: agentProviderDraft,
        baseUrl: agentBaseUrlDraft,
        model: agentModelDraft,
        apiKey: agentApiKeyDraft || undefined
      });
      applySettings(nextSettings);
      applyAgentSettings(nextAgentSettings);
      setSettingsShortcutDraft(nextSettings.hotkey.toggleWindowShortcut);
      setSettingsLayoutModeDraft(nextSettings.layout.mode);
      setSettingsEdgeSnapDraft(nextSettings.layout.edgeSnapEnabled);
      setErrorMessage(null);
      setIsSettingsDialogOpen(false);
    } catch (error) {
      setSettingsDialogError(toErrorMessage(error));
    } finally {
      setIsSettingsDialogSubmitting(false);
    }
  }

  function applyAgentSettings(nextSettings: AgentSettings): void {
    setAgentSettings(nextSettings);
    setAgentProviderDraft(nextSettings.provider);
    setAgentBaseUrlDraft(nextSettings.baseUrl);
    setAgentModelDraft(nextSettings.model);
    setAgentApiKeyDraft('');
  }

  function beginAgentWorkspaceRequest(projectId: string): AgentWorkspaceRequestToken {
    agentWorkspaceRequestEpochRef.current += 1;
    return {
      projectId,
      epoch: agentWorkspaceRequestEpochRef.current
    };
  }

  function isCurrentAgentWorkspaceRequest(request: AgentWorkspaceRequestToken): boolean {
    return isAgentWorkspaceRequestCurrent(
      request,
      activeProjectIdRef.current,
      agentWorkspaceRequestEpochRef.current
    );
  }

  async function loadAgentWorkspace(
    projectId: string,
    preferredConversationId?: string,
    request: AgentWorkspaceRequestToken = beginAgentWorkspaceRequest(projectId)
  ): Promise<void> {
    setIsAgentConversationLoading(true);
    try {
      const conversations = await projectDocs.listAgentConversations(projectId);
      if (!isCurrentAgentWorkspaceRequest(request)) return;
      const conversationId = preferredConversationId && conversations.some((item) => item.id === preferredConversationId)
        ? preferredConversationId
        : conversations[0]?.id;
      const conversation = conversationId
        ? await projectDocs.getAgentConversation(projectId, conversationId)
        : null;
      if (!isCurrentAgentWorkspaceRequest(request)) return;
      setAgentConversations(conversations);
      setActiveAgentConversation(conversation);
      if (conversation) {
        activeAgentConversationIdsRef.current.set(projectId, conversation.id);
        setAgentContextSelections(conversation.contextSelections);
      } else {
        activeAgentConversationIdsRef.current.delete(projectId);
        setAgentContextSelections([]);
      }
    } catch (error) {
      if (isCurrentAgentWorkspaceRequest(request)) showError(error);
    } finally {
      if (isCurrentAgentWorkspaceRequest(request)) setIsAgentConversationLoading(false);
    }
  }

  async function refreshRunningAgentConversation(
    projectId: string,
    conversationId: string,
    request: AgentWorkspaceRequestToken
  ): Promise<void> {
    try {
      const [conversation, conversations] = await Promise.all([
        projectDocs.getAgentConversation(projectId, conversationId),
        projectDocs.listAgentConversations(projectId)
      ]);
      if (!isCurrentAgentWorkspaceRequest(request)) return;
      setAgentConversations(conversations);
      setActiveAgentConversation((current) => current?.id === conversationId ? conversation : current);
    } catch (error) {
      if (isCurrentAgentWorkspaceRequest(request)) showError(error);
    }
  }

  async function refreshAgentConversations(): Promise<void> {
    if (!activeProject) return;
    await loadAgentWorkspace(activeProject.project.id, activeAgentConversation?.id);
  }

  async function createAgentConversation(): Promise<void> {
    // Reset context to "whole project" when starting a fresh conversation,
    // so each new chat begins with a clean slate.
    setAgentContextSelections([]);
    await createAgentConversationForCurrentContext(undefined, []);
  }

  async function createAgentConversationForCurrentContext(
    existingRequest?: AgentWorkspaceRequestToken,
    contextOverride?: AgentContextSelection[]
  ): Promise<AgentConversation> {
    if (!activeProject) throw new Error('请先打开一个项目');
    const projectId = activeProject.project.id;
    const request = existingRequest ?? beginAgentWorkspaceRequest(projectId);
    setIsAgentConversationLoading(true);
    try {
      const conversation = await projectDocs.createAgentConversation({
        projectId,
        contextSelections: contextOverride ?? agentContextSelections
      });
      const conversations = await projectDocs.listAgentConversations(projectId);
      if (isCurrentAgentWorkspaceRequest(request)) {
        activeAgentConversationIdsRef.current.set(projectId, conversation.id);
        setActiveAgentConversation(conversation);
        setAgentConversations(conversations);
      }
      return conversation;
    } finally {
      if (isCurrentAgentWorkspaceRequest(request)) setIsAgentConversationLoading(false);
    }
  }

  async function selectAgentConversation(conversationId: string): Promise<void> {
    if (!activeProject) return;
    const projectId = activeProject.project.id;
    const request = beginAgentWorkspaceRequest(projectId);
    setIsAgentConversationLoading(true);
    try {
      const conversation = await projectDocs.getAgentConversation(projectId, conversationId);
      if (!isCurrentAgentWorkspaceRequest(request)) return;
      activeAgentConversationIdsRef.current.set(projectId, conversation.id);
      setActiveAgentConversation(conversation);
      setAgentContextSelections(conversation.contextSelections);
    } finally {
      if (isCurrentAgentWorkspaceRequest(request)) setIsAgentConversationLoading(false);
    }
  }

  async function renameAgentConversation(conversationId: string, title: string): Promise<void> {
    if (!activeProject) return;
    const projectId = activeProject.project.id;
    const request = beginAgentWorkspaceRequest(projectId);
    const conversation = await projectDocs.renameAgentConversation({ projectId, conversationId, title });
    const conversations = await projectDocs.listAgentConversations(projectId);
    if (!isCurrentAgentWorkspaceRequest(request)) return;
    setActiveAgentConversation((current) => current?.id === conversationId ? conversation : current);
    setAgentConversations(conversations);
  }

  async function deleteAgentConversation(conversationId: string): Promise<void> {
    if (!activeProject) return;
    const projectId = activeProject.project.id;
    const request = beginAgentWorkspaceRequest(projectId);
    await projectDocs.deleteAgentConversation({ projectId, conversationId });
    if (!isCurrentAgentWorkspaceRequest(request)) return;
    if (activeAgentConversationIdsRef.current.get(projectId) === conversationId) {
      activeAgentConversationIdsRef.current.delete(projectId);
      setActiveAgentConversation(null);
    }
    await loadAgentWorkspace(projectId, activeAgentConversationIdsRef.current.get(projectId), request);
  }

  async function sendAgentConversationQuestion(question: string): Promise<void> {
    if (!activeProject) throw new Error('请先打开一个项目');
    const projectId = activeProject.project.id;
    const request = beginAgentWorkspaceRequest(projectId);
    let conversation = activeAgentConversation;
    if (!conversation || !sameAgentContextSelections(conversation.contextSelections, agentContextSelections)) {
      conversation = await createAgentConversationForCurrentContext(request);
    }

    const createdAt = new Date().toISOString();
    const optimisticMessages: AgentConversationMessage[] = [
      ...conversation.messages,
      {
        id: `local-user-${Date.now()}`,
        role: 'user',
        content: question,
        createdAt,
        status: 'completed'
      },
      {
        id: `local-assistant-${Date.now()}`,
        role: 'assistant',
        content: '',
        createdAt,
        status: 'pending',
        steps: []
      }
    ];
    if (isCurrentAgentWorkspaceRequest(request)) {
      setActiveAgentConversation({
        ...conversation,
        status: 'running',
        messageCount: optimisticMessages.length,
        updatedAt: createdAt,
        messages: optimisticMessages
      });
    }

    try {
      const completed = await projectDocs.sendAgentConversationMessage({
        projectId,
        conversationId: conversation.id,
        question
      });
      const conversations = await projectDocs.listAgentConversations(projectId);
      if (isCurrentAgentWorkspaceRequest(request)) {
        setActiveAgentConversation((current) => current?.id === completed.id ? completed : current);
        setAgentConversations(conversations);
      }
    } catch (error) {
      if (isCurrentAgentWorkspaceRequest(request)) {
        await refreshRunningAgentConversation(projectId, conversation.id, request);
      }
      throw error;
    }
  }

  async function editAgentConversationQuestion(messageId: string, question: string): Promise<void> {
    if (!activeProject || !activeAgentConversation) throw new Error('请先打开一个会话');
    const projectId = activeProject.project.id;
    const conversationId = activeAgentConversation.id;
    const request = beginAgentWorkspaceRequest(projectId);
    try {
      const completed = await projectDocs.editAgentConversationMessage({
        projectId,
        conversationId,
        messageId,
        question
      });
      const conversations = await projectDocs.listAgentConversations(projectId);
      if (isCurrentAgentWorkspaceRequest(request)) {
        setActiveAgentConversation((current) => current?.id === completed.id ? completed : current);
        setAgentConversations(conversations);
      }
    } catch (error) {
      if (isCurrentAgentWorkspaceRequest(request)) {
        await refreshRunningAgentConversation(projectId, conversationId, request);
      }
      throw error;
    }
  }

  async function cancelAgentConversationRun(): Promise<void> {
    if (!activeProject || !activeAgentConversation) return;
    const projectId = activeProject.project.id;
    const request = beginAgentWorkspaceRequest(projectId);
    setIsAgentConversationLoading(true);
    try {
      const conversation = await projectDocs.cancelAgentConversationRun({
        projectId,
        conversationId: activeAgentConversation.id
      });
      const conversations = await projectDocs.listAgentConversations(projectId);
      if (isCurrentAgentWorkspaceRequest(request)) {
        setActiveAgentConversation(conversation);
        setAgentConversations(conversations);
      }
    } finally {
      if (isCurrentAgentWorkspaceRequest(request)) setIsAgentConversationLoading(false);
    }
  }

  function addAgentContext(selection: AgentContextSelection): void {
    const alreadySelected = agentContextSelections.some(
      (candidate) => candidate.kind === selection.kind && candidate.id === selection.id
    );
    if (!alreadySelected) {
      setAgentContextSelections((current) => [...current, selection].sort((left, right) =>
        `${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`)
      ));
      clearActiveAgentConversationForContextChange();
    }
    setIsAgentPanelOpen(true);
    setInspectorOpen(false);
  }

  function removeAgentContext(selection: AgentContextSelection): void {
    setAgentContextSelections((current) =>
      current.filter((candidate) => candidate.kind !== selection.kind || candidate.id !== selection.id)
    );
    clearActiveAgentConversationForContextChange();
  }

  function resetAgentContext(): void {
    setAgentContextSelections([]);
    clearActiveAgentConversationForContextChange();
  }

  function clearActiveAgentConversationForContextChange(): void {
    const projectId = activeProject?.project.id;
    if (projectId) activeAgentConversationIdsRef.current.delete(projectId);
    agentWorkspaceRequestEpochRef.current += 1;
    setIsAgentConversationLoading(false);
    setActiveAgentConversation(null);
  }

  async function persistSidebarWidth(width: number): Promise<void> {
    await persistLayout({ sidebarWidth: width });
  }

  async function persistAgentPanelWidth(width: number): Promise<void> {
    await persistLayout({ agentPanelWidth: width });
  }

  async function persistLayout(update: Partial<AppLayoutSettings>): Promise<void> {
    const nextLayout = sanitizeLayoutSettings({
      ...settings.layout,
      sidebarWidth,
      agentPanelWidth,
      sidebarOpen,
      documentDetailsOpen,
      inspectorOpen,
      ...update
    });
    setSidebarWidth(nextLayout.sidebarWidth);
    setAgentPanelWidth(nextLayout.agentPanelWidth);
    setSidebarOpen(nextLayout.sidebarOpen);
    setDocumentDetailsOpen(nextLayout.documentDetailsOpen);
    setInspectorOpen(nextLayout.inspectorOpen);

    try {
      const nextSettings = await projectDocs.updateLayout(nextLayout);
      applySettings(nextSettings);
      setErrorMessage(null);
    } catch (error) {
      showError(error);
    }
  }

  function setDocumentDetailsPanelOpen(open: boolean): void {
    void persistLayout({ documentDetailsOpen: open });
  }

  function setSidebarPanelOpen(open: boolean): void {
    void persistLayout({ sidebarOpen: open });
  }

  function setInspectorPanelOpen(open: boolean): void {
    void persistLayout({ inspectorOpen: open });
  }

  async function startCreateProject(): Promise<void> {
    if (settings.workspacePath) {
      setProjectNameDraft('');
      setIsCreateProjectFormOpen(true);
      setErrorMessage(null);
      return;
    }

    const nextSettings = await chooseWorkspace();
    if (nextSettings?.workspacePath) {
      setProjectNameDraft('');
      setIsCreateProjectFormOpen(true);
      setErrorMessage(null);
    }
  }

  async function submitCreateProject(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    const projectName = projectNameDraft.trim();
    if (!projectName) {
      setErrorMessage('项目名称不能为空');
      return;
    }

    const workspacePath = settings.workspacePath;
    if (!workspacePath) {
      setErrorMessage('请先选择工作空间');
      return;
    }

    setIsCreatingProject(true);
    try {
      const project = await projectDocs.createProject(workspacePath, projectName);
      const nextProjects = await projectDocs.listProjects(workspacePath);
      setProjects(nextProjects);
      setProjectNameDraft('');
      setIsCreateProjectFormOpen(false);
      await openProject(project.id);
    } catch (error) {
      showError(error);
    } finally {
      setIsCreatingProject(false);
    }
  }

  async function openProject(projectId: string): Promise<void> {
    try {
      const details = await projectDocs.openProject(projectId);
      if (activeProjectIdRef.current !== details.project.id) {
        agentWorkspaceRequestEpochRef.current += 1;
        setAgentConversations([]);
        setActiveAgentConversation(null);
        setIsAgentConversationLoading(false);
      }
      setActiveProject(details);
      setProjectListReturnProjectId(null);
      setIsProjectListOpen(false);
      setSettings((current) => ({ ...current, lastProjectId: projectId }));
      setSelectedDirectoryId(details.treeNodes[0]?.id ?? null);
      setSelectedDocumentId(null);
      setSelectedDocumentPreview(null);
      setOpenDocumentTabIds([]);
      setAgentContextSelections([]);
      setExpandedDirectoryIds(defaultExpandedDirectoryIds(details));
      setRecentlyAddedTreeItems(null);
      setSearchQuery('');
      setErrorMessage(null);
    } catch (error) {
      showError(error);
    }
  }

  async function refreshProject(): Promise<void> {
    if (!activeProject) {
      return;
    }
    try {
      const details = await projectDocs.openProject(activeProject.project.id);
      applyProjectDetails(details);
    } catch (error) {
      showError(error);
    }
  }

  async function shareCurrentProject(): Promise<void> {
    if (!activeProject || isSharingProject) {
      return;
    }

    setIsSharingProject(true);
    try {
      await runVoidAction(async () => projectDocs.shareProject(activeProject.project.id));
    } finally {
      setIsSharingProject(false);
    }
  }

  function applyProjectDetails(details: ProjectDetails): void {
    const documentIds = new Set<string>(details.documents.map((document) => document.id));
    const directoryIds = new Set<string>(details.treeNodes.map((node) => node.id));
    setActiveProject(details);
    setOpenDocumentTabIds((current) => current.filter((documentId) => documentIds.has(documentId)));
    setExpandedDirectoryIds((current) => keepExistingExpandedDirectories(current, details));
    setAgentContextSelections((current) => current.filter((selection) =>
      selection.kind === 'directory' ? directoryIds.has(selection.id) : documentIds.has(selection.id)
    ));
    if (selectedDirectoryId && !details.treeNodes.some((node) => node.id === selectedDirectoryId)) {
      setSelectedDirectoryId(details.treeNodes[0]?.id ?? null);
    }
    if (selectedDocumentId && !details.documents.some((document) => document.id === selectedDocumentId)) {
      setSelectedDocumentId(null);
      setSelectedDocumentPreview(null);
    }
  }

  async function openProjectList(): Promise<void> {
    await ensureSimpleModeExpanded();
    setIsAgentPanelOpen(false);
    setProjectListReturnProjectId(activeProject?.project.id ?? settings.lastProjectId);
    setIsProjectListOpen(true);
  }

  dockActionHandlerRef.current = (action) => {
    if (action === 'openProjectList') {
      void openProjectList();
      return;
    }

    if (action === 'openSettings') {
      void openSettingsDialog();
    }
  };

  async function selectDirectory(directoryId: string, options?: { preserveSearch?: boolean }): Promise<void> {
    setIsProjectListOpen(false);
    setSelectedDirectoryId(directoryId);
    setSelectedDocumentId(null);
    setSelectedDocumentPreview(null);
    if (!options?.preserveSearch) {
      setSearchQuery('');
    }
  }

  async function selectSimpleModeDirectory(directoryId: string): Promise<void> {
    return selectDirectory(directoryId, { preserveSearch: true });
  }

  async function selectDocument(documentId: string): Promise<void> {
    setIsProjectListOpen(false);
    setOpenDocumentTabIds((current) => (current.includes(documentId) ? current : [...current, documentId]));
    await activateDocumentTab(documentId);
  }

  async function activateDocumentTab(documentId: string): Promise<void> {
    if (!activeProject) {
      return;
    }

    const document = activeProject.documents.find((candidate) => candidate.id === documentId);
    if (!document) {
      return;
    }

    setSelectedDocumentId(documentId);
    setSelectedDirectoryId(document.directoryId);
    setSearchQuery('');
    setIsPreviewLoading(true);

    try {
      const preview = await projectDocs.getDocumentPreview(activeProject.project.id, documentId);
      setSelectedDocumentPreview(preview);
      setErrorMessage(null);
    } catch (error) {
      setSelectedDocumentPreview(null);
      showError(error);
    } finally {
      setIsPreviewLoading(false);
    }
  }

  async function closeDocumentTab(documentId: string): Promise<void> {
    const closingIndex = openDocumentTabIds.indexOf(documentId);
    const nextTabIds = openDocumentTabIds.filter((candidate) => candidate !== documentId);
    setOpenDocumentTabIds(nextTabIds);
    closeDocumentTabBatchMenu();

    if (selectedDocumentId !== documentId) {
      return;
    }

    const nextDocumentId = nextTabIds[closingIndex] ?? nextTabIds[closingIndex - 1] ?? null;
    if (nextDocumentId) {
      await activateDocumentTab(nextDocumentId);
      return;
    }

    setSelectedDocumentId(null);
    setSelectedDocumentPreview(null);
    setIsPreviewLoading(false);
  }

  function clearActiveDocumentTab(): void {
    setSelectedDocumentId(null);
    setSelectedDocumentPreview(null);
    setIsPreviewLoading(false);
  }

  function closeAllDocumentTabs(): void {
    setOpenDocumentTabIds([]);
    closeDocumentTabBatchMenu();
    clearActiveDocumentTab();
  }

  async function closeOtherDocumentTabs(): Promise<void> {
    const targetDocumentId = documentTabBatchMenuDocumentId ?? selectedDocumentId;
    if (!targetDocumentId) {
      return;
    }

    setOpenDocumentTabIds([targetDocumentId]);
    closeDocumentTabBatchMenu();

    if (selectedDocumentId !== targetDocumentId) {
      await activateDocumentTab(targetDocumentId);
    }
  }

  async function closeDocumentTabsToRight(): Promise<void> {
    const targetDocumentId = documentTabBatchMenuDocumentId ?? selectedDocumentId;
    if (!targetDocumentId) {
      return;
    }

    const targetTabIndex = openDocumentTabIds.indexOf(targetDocumentId);
    if (targetTabIndex < 0) {
      return;
    }

    const nextTabIds = openDocumentTabIds.slice(0, targetTabIndex + 1);
    setOpenDocumentTabIds(nextTabIds);
    closeDocumentTabBatchMenu();

    if (selectedDocumentId && !nextTabIds.includes(selectedDocumentId)) {
      await activateDocumentTab(targetDocumentId);
    }
  }

  function openDocumentTabBatchMenu(event: ContextMenuTriggerEvent, documentId: string): void {
    event.preventDefault();
    event.stopPropagation();
    setContextMenu(null);
    setDocumentTabBatchMenuDocumentId(documentId);
    setDocumentTabBatchMenuPosition(clampDocumentTabBatchMenuPosition(event.clientX, event.clientY));
  }

  function closeDocumentTabBatchMenu(): void {
    setDocumentTabBatchMenuPosition(null);
    setDocumentTabBatchMenuDocumentId(null);
  }

  function closeOpenMenus(): void {
    setContextMenu(null);
    closeDocumentTabBatchMenu();
  }

  function clearSearch(): void {
    setSearchQuery('');
    searchInputRef.current?.focus();
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Escape' || !searchQuery) {
      return;
    }

    event.preventDefault();
    clearSearch();
  }

  function toggleDirectoryExpanded(directoryId: string): void {
    setExpandedDirectoryIds((current) => {
      const next = new Set<string>(current);
      if (next.has(directoryId)) {
        next.delete(directoryId);
      } else {
        next.add(directoryId);
      }
      return next;
    });
  }

  function toggleSimpleModeDirectoryExpanded(directoryId: string): void {
    if (!searchQuery.trim()) {
      toggleDirectoryExpanded(directoryId);
      return;
    }

    setSearchCollapsedDirectoryIds((current) =>
      toggleSearchDirectoryCollapsedIds(activeProject?.treeNodes ?? [], current, directoryId)
    );
  }

  async function createRootDirectory(): Promise<void> {
    if (!activeProject) {
      return;
    }
    openActionDialog({ type: 'create-directory', directoryId: null, name: '' });
  }

  async function createDirectory(parentId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    openActionDialog({ type: 'create-directory', directoryId: parentId, name: '' });
  }

  async function renameDirectory(directoryId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    const directory = activeProject.treeNodes.find((node) => node.id === directoryId);
    if (!directory) {
      return;
    }
    openActionDialog({ type: 'rename-directory', directoryId, name: directory.name });
  }

  async function deleteDirectory(directoryId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    const directory = activeProject.treeNodes.find((node) => node.id === directoryId);
    if (!directory) {
      return;
    }
    if (directory.isFixed) {
      setContextMenu(null);
      setErrorMessage('固定阶段目录不能删除。');
      return;
    }
    const deleteSummary = getDirectoryDeleteSummary(activeProject, directoryId);
    openActionDialog({ type: 'delete-directory', directoryId, deleteSummary });
  }

  async function addLocalDocument(directoryId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    openActionDialog({ type: 'add-local-document', directoryId, title: '' });
  }

  async function addLocalDirectory(directoryId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    const completed = await runProjectAction(() =>
      projectDocs.chooseAndAddLocalDirectory({
        projectId: activeProject.project.id,
        directoryId
      })
    );
    if (completed) {
      setExpandedDirectoryIds((current) => new Set<string>(current).add(directoryId));
    }
  }

  async function addRemoteDirectory(directoryId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    openActionDialog({ type: 'add-remote-directory', directoryId, name: '', remotePath: '' });
  }

  async function addOnlineDocument(directoryId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    openActionDialog({ type: 'add-online-document', directoryId, title: '', url: '' });
  }

  function onDragOverDirectory(event: React.DragEvent, node: TreeNode): void {
    if (!hasSupportedDropData(event.dataTransfer)) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    setDropTargetDirectoryId(node.id);
    const draggedDocument = draggedDocumentId
      ? activeProject?.documents.find((document) => document.id === draggedDocumentId) ?? null
      : null;
    event.dataTransfer.dropEffect = draggedDocument
      ? canMoveDocumentToDirectory(draggedDocument, node) ? 'move' : 'none'
      : canAcceptDropOnDirectory(node) ? 'copy' : 'none';
  }

  function onDragLeaveDirectory(event: React.DragEvent, node: TreeNode): void {
    event.stopPropagation();
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) {
      return;
    }
    setDropTargetDirectoryId((current) => (current === node.id ? null : current));
  }

  async function onDropOnDirectory(event: React.DragEvent, node: TreeNode): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    setDropTargetDirectoryId(null);

    if (!activeProject) {
      return;
    }

    const internalDocumentId = event.dataTransfer.getData(INTERNAL_DOCUMENT_DRAG_TYPE) || draggedDocumentId;
    if (internalDocumentId) {
      setDraggedDocumentId(null);
      const document = activeProject.documents.find((candidate) => candidate.id === internalDocumentId);
      if (!document || document.directoryId === node.id) {
        return;
      }
      if (!canMoveDocumentToDirectory(document, node)) {
        setErrorMessage('远程目录中的文件不能移动，远程目录也不能作为移动目标。');
        return;
      }

      const completed = await runProjectAction(() =>
        projectDocs.moveDocument({
          projectId: activeProject.project.id,
          documentId: document.id,
          targetDirectoryId: node.id
        })
      );
      if (completed) {
        setExpandedDirectoryIds((current) => new Set<string>(current).add(node.id));
      }
      return;
    }

    if (!canAcceptDropOnDirectory(node)) {
      setErrorMessage('远程目录不能作为拖入目标，请拖到本地项目目录。');
      return;
    }

    try {
      const item = await createDropImportItem(event.dataTransfer);
      if (!item) {
        return;
      }
      openActionDialog({ type: 'confirm-drop-import', directoryId: node.id, item });
    } catch (error) {
      showError(error);
    }
  }

  function onDragStartDocument(event: React.DragEvent, document: DocumentItem): void {
    if (document.storageType === 'RemoteFile') {
      event.preventDefault();
      setErrorMessage('远程目录中的文件不能移动。');
      return;
    }

    event.dataTransfer.setData(INTERNAL_DOCUMENT_DRAG_TYPE, document.id);
    event.dataTransfer.effectAllowed = 'move';
    setDraggedDocumentId(document.id);
    setErrorMessage(null);
  }

  function onDragEndDocument(): void {
    setDraggedDocumentId(null);
    setDropTargetDirectoryId(null);
  }

  async function createDropImportItem(dataTransfer: DataTransfer): Promise<DropImportItem | null> {
    const droppedUrl = extractDroppedUrl(dataTransfer);
    if (droppedUrl) {
      const title = await projectDocs.suggestOnlineDocumentTitle(droppedUrl);
      return { kind: 'online-document', url: droppedUrl, title };
    }

    if (dataTransfer.files.length > 1) {
      throw new Error('一次只能拖入一个文件、目录或链接。');
    }

    const file = dataTransfer.files.item(0);
    if (file) {
      const sourcePath = projectDocs.getPathForFile(file);
      if (!sourcePath) {
        throw new Error('无法读取拖入内容的本机路径。');
      }
      return createDropImportItemFromPath(sourcePath);
    }

    const droppedPath = extractDroppedPath(dataTransfer);
    if (droppedPath) {
      return createDropImportItemFromPath(droppedPath);
    }

    return null;
  }

  async function createDropImportItemFromPath(sourcePath: string): Promise<DropImportItem> {
    const inspection = await projectDocs.inspectDroppedPath(sourcePath);
    const title = inspection.name || basenameFromDroppedPath(inspection.path);

    if (inspection.isRemote && inspection.kind === 'directory') {
      return { kind: 'remote-directory', sourcePath: inspection.path, title };
    }
    if (inspection.isRemote) {
      throw new Error('暂不支持拖入局域网文件，请先确认是复制到本地还是只登记远程文件。');
    }
    if (inspection.kind === 'directory') {
      return { kind: 'local-directory', sourcePath: inspection.path, title };
    }

    return { kind: 'local-file', sourcePath: inspection.path, title: stripFileExtension(title) };
  }

  async function openDirectoryInExplorer(directoryId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    await runVoidAction(async () => projectDocs.openDirectoryInExplorer(activeProject.project.id, directoryId));
  }

  async function openDocument(documentId: string): Promise<void> {
    if (!activeProject) {
      return;
    }

    await runProjectAction(async () => projectDocs.openDocument(activeProject.project.id, documentId));
  }

  async function openDocumentInExplorer(documentId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    await runVoidAction(async () => projectDocs.openDocumentInExplorer(activeProject.project.id, documentId));
  }

  async function renameDocument(documentId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    const document = activeProject.documents.find((candidate) => candidate.id === documentId);
    if (!document) {
      return;
    }
    openActionDialog({ type: 'rename-document', documentId, title: document.title });
  }

  async function deleteDocument(documentId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    const document = activeProject.documents.find((candidate) => candidate.id === documentId);
    if (!document) {
      return;
    }
    openActionDialog({ type: 'delete-document', documentId });
  }

  async function toggleFavorite(documentId: string): Promise<void> {
    if (!activeProject) {
      return;
    }
    await runProjectAction(async () => projectDocs.toggleFavorite(activeProject.project.id, documentId));
  }

  function openActionDialog(dialog: ActionDialogState): void {
    setContextMenu(null);
    setActionDialog(dialog);
    setActionDialogError(null);
    setErrorMessage(null);
  }

  function closeActionDialog(): void {
    if (isActionDialogSubmitting) {
      return;
    }
    setActionDialog(null);
    setActionDialogError(null);
  }

  function updateActionDialogDraft(update: Record<string, string>): void {
    setActionDialog((current) => (current ? ({ ...current, ...update } as ActionDialogState) : current));
    setActionDialogError(null);
  }

  async function submitActionDialog(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!actionDialog) {
      return;
    }

    setIsActionDialogSubmitting(true);
    setActionDialogError(null);

    try {
      const completed = await runActionDialog(actionDialog, activeProject);
      if (completed) {
        setActionDialog(null);
      }
    } finally {
      setIsActionDialogSubmitting(false);
    }
  }

  async function runActionDialog(dialog: ActionDialogState, projectDetails: ProjectDetails | null): Promise<boolean> {
    switch (dialog.type) {
      case 'create-directory': {
        if (!projectDetails) {
          return false;
        }
        const name = dialog.name.trim();
        if (!name) {
          setActionDialogError('目录名称不能为空');
          return false;
        }
        const completed = await runProjectAction(() =>
          projectDocs.createDirectory({
            projectId: projectDetails.project.id,
            parentId: dialog.directoryId,
            name
          })
        );
        const parentDirectoryId = dialog.directoryId;
        if (completed && parentDirectoryId) {
          setExpandedDirectoryIds((current) => new Set<string>(current).add(parentDirectoryId));
        }
        return completed;
      }
      case 'rename-directory': {
        if (!projectDetails) {
          return false;
        }
        const name = dialog.name.trim();
        const directory = projectDetails.treeNodes.find((node) => node.id === dialog.directoryId);
        if (!name) {
          setActionDialogError('目录名称不能为空');
          return false;
        }
        if (directory && name === directory.name) {
          return true;
        }
        return runProjectAction(() =>
          projectDocs.renameDirectory({
            projectId: projectDetails.project.id,
            directoryId: dialog.directoryId,
            name
          })
        );
      }
      case 'delete-directory':
        if (!projectDetails) {
          return false;
        }
        return runProjectAction(() =>
          projectDocs.deleteDirectory(projectDetails.project.id, dialog.directoryId, !dialog.deleteSummary.isEmpty)
        );
      case 'add-remote-directory': {
        if (!projectDetails) {
          return false;
        }
        const remotePath = dialog.remotePath.trim();
        if (!remotePath) {
          setActionDialogError('远程目录路径不能为空');
          return false;
        }
        const completed = await runProjectAction(() =>
          projectDocs.addRemoteDirectory({
            projectId: projectDetails.project.id,
            parentId: dialog.directoryId,
            name: dialog.name.trim() || undefined,
            remotePath
          })
        );
        if (completed) {
          setExpandedDirectoryIds((current) => new Set<string>(current).add(dialog.directoryId));
        }
        return completed;
      }
      case 'add-local-document': {
        if (!projectDetails) {
          return false;
        }
        const localCompleted = await runProjectAction(() =>
          projectDocs.chooseAndAddLocalDocument({
            projectId: projectDetails.project.id,
            directoryId: dialog.directoryId,
            title: dialog.title.trim() || undefined
          })
        );
        if (localCompleted) {
          setExpandedDirectoryIds((current) => new Set<string>(current).add(dialog.directoryId));
        }
        return localCompleted;
      }
      case 'add-online-document': {
        if (!projectDetails) {
          return false;
        }
        const title = dialog.title.trim();
        const url = dialog.url.trim();
        if (!title) {
          setActionDialogError('在线文档标题不能为空');
          return false;
        }
        if (!url) {
          setActionDialogError('在线文档地址不能为空');
          return false;
        }
        const onlineCompleted = await runProjectAction(() =>
          projectDocs.addOnlineDocument({
            projectId: projectDetails.project.id,
            directoryId: dialog.directoryId,
            title,
            url
          })
        );
        if (onlineCompleted) {
          setExpandedDirectoryIds((current) => new Set<string>(current).add(dialog.directoryId));
        }
        return onlineCompleted;
      }
      case 'confirm-drop-import': {
        if (!projectDetails) {
          return false;
        }

        const completed = await runProjectAction(() => {
          switch (dialog.item.kind) {
            case 'local-file':
              return projectDocs.addLocalDocumentByPath({
                projectId: projectDetails.project.id,
                directoryId: dialog.directoryId,
                sourceFilePath: dialog.item.sourcePath,
                title: dialog.item.title
              });
            case 'local-directory':
              return projectDocs.addLocalDirectoryByPath({
                projectId: projectDetails.project.id,
                directoryId: dialog.directoryId,
                sourceDirectoryPath: dialog.item.sourcePath
              });
            case 'remote-directory':
              return projectDocs.addRemoteDirectory({
                projectId: projectDetails.project.id,
                parentId: dialog.directoryId,
                remotePath: dialog.item.sourcePath,
                name: dialog.item.title
              });
            case 'online-document':
              return projectDocs.addOnlineDocument({
                projectId: projectDetails.project.id,
                directoryId: dialog.directoryId,
                title: dialog.item.title,
                url: dialog.item.url
              });
          }
        });
        if (completed) {
          setExpandedDirectoryIds((current) => new Set<string>(current).add(dialog.directoryId));
        }
        return completed;
      }
      case 'rename-document': {
        if (!projectDetails) {
          return false;
        }
        const title = dialog.title.trim();
        const document = projectDetails.documents.find((candidate) => candidate.id === dialog.documentId);
        if (!title) {
          setActionDialogError('文档标题不能为空');
          return false;
        }
        if (document && title === document.title) {
          return true;
        }
        return runProjectAction(() =>
          projectDocs.renameDocument({
            projectId: projectDetails.project.id,
            documentId: dialog.documentId,
            title
          })
        );
      }
      case 'delete-document':
        if (!projectDetails) {
          return false;
        }
        return runProjectAction(() => projectDocs.deleteDocument(projectDetails.project.id, dialog.documentId));
    }
  }

  async function runProjectAction(action: () => Promise<ProjectDetails>): Promise<boolean> {
    try {
      const previousDetails = snapshotProjectTree(activeProject);
      const details = await action();
      const additions = findTreeAdditions(previousDetails, details);
      applyProjectDetails(details);
      if (additions.primaryItem) {
        setRecentlyAddedTreeItems({
          directoryIds: new Set<string>(additions.directoryIds),
          documentIds: new Set<string>(additions.documentIds),
          primaryItem: additions.primaryItem
        });
        setExpandedDirectoryIds((current) => {
          const next = new Set<string>(current);
          for (const directoryId of additions.directoryIdsToExpand) {
            next.add(directoryId);
          }
          return next;
        });
        setSearchQuery('');
        setSearchCollapsedDirectoryIds(new Set<string>());
      }
      setErrorMessage(null);
      setActionDialogError(null);
      return true;
    } catch (error) {
      const message = toErrorMessage(error);
      setErrorMessage(message);
      setActionDialogError(message);
      return false;
    }
  }

  async function runVoidAction(action: () => Promise<void>): Promise<boolean> {
    try {
      await action();
      setErrorMessage(null);
      return true;
    } catch (error) {
      showError(error);
      return false;
    }
  }

  function showError(error: unknown): void {
    setErrorMessage(toErrorMessage(error));
  }

  const selectedDirectory = useMemo(() => {
    return activeProject?.treeNodes.find((node) => node.id === selectedDirectoryId) ?? null;
  }, [activeProject, selectedDirectoryId]);

  const selectedDocument = useMemo(() => {
    return activeProject?.documents.find((document) => document.id === selectedDocumentId) ?? null;
  }, [activeProject, selectedDocumentId]);

  const agentContextDirectoryIds = useMemo(
    () => new Set(agentContextSelections.filter((selection) => selection.kind === 'directory').map((selection) => selection.id)),
    [agentContextSelections]
  );
  const agentContextDocumentIds = useMemo(
    () => new Set(agentContextSelections.filter((selection) => selection.kind === 'document').map((selection) => selection.id)),
    [agentContextSelections]
  );

  const openDocumentTabs = useMemo(() => {
    if (!activeProject) {
      return [];
    }

    return openDocumentTabIds
      .map((documentId) => activeProject.documents.find((document) => document.id === documentId) ?? null)
      .filter((document): document is DocumentItem => Boolean(document));
  }, [activeProject, openDocumentTabIds]);

  const normalizedSearchQueries = normalizeSearchQueries(searchQuery);

  const visibleDocuments = useMemo(() => {
    if (!activeProject) {
      return [];
    }
    const documents = normalizedSearchQueries.length > 0
      ? activeProject.documents.filter((document) => matchesDocument(document, normalizedSearchQueries))
      : activeProject.documents.filter((document) => document.directoryId === selectedDirectoryId);
    return [...documents].sort(compareDocuments);
  }, [activeProject, searchQuery, selectedDirectoryId]);

  const recentDocuments = useMemo(() => {
    if (!activeProject) {
      return [];
    }
    return activeProject.documents
      .filter((document) => document.lastOpenedAt)
      .sort((left, right) => String(right.lastOpenedAt).localeCompare(String(left.lastOpenedAt)))
      .slice(0, 5);
  }, [activeProject]);

  const workbenchStyle = useMemo(
    () => ({
      '--sidebar-width': `${sidebarWidth}px`,
      '--agent-panel-width': `${agentPanelWidth}px`
    }) as React.CSSProperties,
    [agentPanelWidth, sidebarWidth]
  );
  const workbenchClassName = useMemo(
    () =>
      [
        'workbench',
        sidebarOpen ? null : 'sidebar-collapsed',
        inspectorOpen ? null : 'inspector-collapsed',
        isAgentPanelOpen ? 'agent-open' : null
      ]
        .filter(Boolean)
        .join(' '),
    [inspectorOpen, isAgentPanelOpen, sidebarOpen]
  );
  const activeProjectListReturnProjectId = activeProject
    ? resolveProjectListReturnProjectId(projects, projectListReturnProjectId ?? activeProject.project.id)
    : null;

  function resizeSidebarWithKeyboard(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }

    event.preventDefault();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const step = event.shiftKey ? 40 : 16;
    const nextWidth = sanitizeLayoutSettings({ sidebarWidth: sidebarWidth + direction * step }).sidebarWidth;
    setSidebarWidth(nextWidth);
    void persistSidebarWidth(nextWidth);
  }

  function resizeAgentPanelWithKeyboard(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }

    event.preventDefault();
    // 面板在右侧：向左拖拽分隔线会加宽面板。
    const direction = event.key === 'ArrowLeft' ? 1 : -1;
    const step = event.shiftKey ? 40 : 16;
    const nextWidth = sanitizeLayoutSettings({ agentPanelWidth: agentPanelWidth + direction * step }).agentPanelWidth;
    setAgentPanelWidth(nextWidth);
    void persistAgentPanelWidth(nextWidth);
  }

  function renderSettingsDialog(): JSX.Element | null {
    if (!isSettingsDialogOpen) {
      return null;
    }

    return (
      <SettingsDialog
        settings={settings}
        shortcutDraft={settingsShortcutDraft}
        layoutModeDraft={settingsLayoutModeDraft}
        edgeSnapEnabledDraft={settingsEdgeSnapDraft}
        agentSettings={agentSettings}
        agentProviderDraft={agentProviderDraft}
        agentBaseUrlDraft={agentBaseUrlDraft}
        agentModelDraft={agentModelDraft}
        agentApiKeyDraft={agentApiKeyDraft}
        errorMessage={settingsDialogError}
        isSubmitting={isSettingsDialogSubmitting}
        onShortcutChange={(value) => {
          setSettingsShortcutDraft(value);
          setSettingsDialogError(null);
        }}
        onLayoutModeChange={(value) => {
          setSettingsLayoutModeDraft(value);
          setSettingsDialogError(null);
        }}
        onEdgeSnapEnabledChange={(value) => {
          setSettingsEdgeSnapDraft(value);
          setSettingsDialogError(null);
        }}
        onAgentProviderChange={(provider) => {
          const preset = AGENT_PROVIDER_PRESETS[provider];
          setAgentProviderDraft(provider);
          if (provider !== 'custom') {
            setAgentBaseUrlDraft(preset.baseUrl);
            setAgentModelDraft(preset.model);
          }
        }}
        onAgentBaseUrlChange={setAgentBaseUrlDraft}
        onAgentModelChange={setAgentModelDraft}
        onAgentApiKeyChange={setAgentApiKeyDraft}
        onShortcutCaptureError={setSettingsDialogError}
        onChooseWorkspace={chooseWorkspaceFromSettings}
        onSubmit={submitSettingsDialog}
        onCancel={closeSettingsDialog}
      />
    );
  }

  if (isLoading) {
    return <div className="app-loading" role="status">正在加载项目文档管理工具...</div>;
  }

  if (!activeProject) {
    const returnProjectId = resolveProjectListReturnProjectId(
      projects,
      projectListReturnProjectId ?? settings.lastProjectId
    );

    return (
      <>
        <ProjectSelection
          projects={projects}
          activeProjectId={null}
          workspacePath={settings.workspacePath}
          compact={isSimpleMode}
          errorMessage={errorMessage}
          returnProjectId={returnProjectId}
          onOpenSettings={openSettingsDialog}
          onReturnToProject={openProject}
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
        {actionDialog && (
          <ActionDialog
            state={actionDialog}
            projectDetails={null}
            errorMessage={actionDialogError}
            isSubmitting={isActionDialogSubmitting}
            onChange={updateActionDialogDraft}
            onSubmit={submitActionDialog}
            onCancel={closeActionDialog}
          />
        )}
        {renderSettingsDialog()}
      </>
    );
  }

  if (isSimpleMode) {
    return (
      <div className="simple-mode-shell">
        <header className="simple-mode-header">
          <div className="project-name" title={activeProject.project.name}>
            {activeProject.project.name}
          </div>
          <div className="simple-mode-actions">
            {settings.layout.edgeSnapEnabled && (
              <button
                className={isSimpleModeDocked ? 'rail-button dock-toggle-button dock-toggle-button-expanded active' : 'rail-button dock-toggle-button dock-toggle-button-expanded'}
                type="button"
                title="贴边隐藏"
                aria-label="贴边隐藏"
                aria-pressed={isSimpleModeDocked}
                onClick={() => {
                  void setSimpleModeDockedState(true);
                }}
              >
                <ChevronRight size={18} />
              </button>
            )}
            <button
              className={isProjectListOpen ? 'rail-button active' : 'rail-button'}
              type="button"
              title="项目列表"
              aria-label="项目列表"
              aria-pressed={isProjectListOpen}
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
            <button
              className={isAgentPanelOpen ? 'rail-button active' : 'rail-button'}
              type="button"
              title={isAgentPanelOpen ? '返回文档' : '智能问答'}
              aria-label={isAgentPanelOpen ? '返回文档' : '智能问答'}
              aria-pressed={isAgentPanelOpen}
              onClick={() => {
                setIsProjectListOpen(false);
                setIsAgentPanelOpen((open) => !open);
              }}
            >
              <Bot size={18} />
            </button>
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
        </header>
        {errorMessage && <div className="error-banner" role="alert">{errorMessage}</div>}
        {projectDocsClient.runtimeMode === 'browser-demo' && (
          <div className="info-banner" role="status">当前是浏览器演示模式：按钮可交互，但本地文件复制和资源管理器打开只在 Electron 客户端中生效。</div>
        )}
        <div className="simple-mode-tree">
          {isAgentPanelOpen ? (
            <AgentPanel
              projectDetails={activeProject}
              contextSelections={agentContextSelections}
              settings={agentSettings}
              conversations={agentConversations}
              activeConversation={activeAgentConversation}
              isLoading={isAgentConversationLoading}
              onClose={() => setIsAgentPanelOpen(false)}
              onOpenSettings={openSettingsDialog}
              onRemoveContext={removeAgentContext}
              onResetContext={resetAgentContext}
              onAddContext={addAgentContext}
              onOpenDocument={openDocument}
              onCreateConversation={createAgentConversation}
              onSelectConversation={selectAgentConversation}
              onRenameConversation={renameAgentConversation}
              onDeleteConversation={deleteAgentConversation}
              onSend={sendAgentConversationQuestion}
              onEditMessage={editAgentConversationQuestion}
              onCancel={cancelAgentConversationRun}
              onRefresh={refreshAgentConversations}
              onUpdateModel={async (input) => {
                const nextSettings = await projectDocs.updateAgentSettings(input);
                applyAgentSettings(nextSettings);
              }}
            />
          ) : isProjectListOpen ? (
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
              <div className="simple-mode-tree-search">
                <SearchBox
                  inputRef={searchInputRef}
                  query={searchQuery}
                  aria-label="搜索目录或文档"
                  placeholder="搜索目录或文档..."
                  onQueryChange={setSearchQuery}
                  onKeyDown={handleSearchKeyDown}
                  onClear={clearSearch}
                />
              </div>
              <DirectoryTree
                nodes={activeProject.treeNodes}
                documents={activeProject.documents}
                searchQuery={searchQuery}
                searchCollapsedDirectoryIds={searchCollapsedDirectoryIds}
                selectedDirectoryId={selectedDirectoryId}
                selectedDocumentId={selectedDocumentId}
                agentContextDirectoryIds={agentContextDirectoryIds}
                agentContextDocumentIds={agentContextDocumentIds}
                expandedDirectoryIds={expandedDirectoryIds}
                dropTargetDirectoryId={dropTargetDirectoryId}
                draggedDocumentId={draggedDocumentId}
                recentlyAddedDirectoryIds={recentlyAddedTreeItems?.directoryIds ?? EMPTY_TREE_ITEM_IDS}
                recentlyAddedDocumentIds={recentlyAddedTreeItems?.documentIds ?? EMPTY_TREE_ITEM_IDS}
                onSelect={selectSimpleModeDirectory}
                onToggleExpanded={toggleSimpleModeDirectoryExpanded}
                onSelectDocument={openDocument}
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
            </>
          )}
        </div>

        {contextMenu && (
          <ContextMenu
            state={contextMenu}
            agentContextSelections={agentContextSelections}
            onAddAgentContext={addAgentContext}
            onResetAgentContext={resetAgentContext}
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
                <div className="sidebar-header-actions">
                  <button
                    className="icon-button"
                    type="button"
                    title="刷新目录"
                    aria-label="刷新目录"
                    onClick={refreshProject}
                  >
                    <RotateCcw size={14} />
                  </button>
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
              </div>
              <DirectoryTree
                nodes={activeProject.treeNodes}
                documents={activeProject.documents}
                selectedDirectoryId={selectedDirectoryId}
                selectedDocumentId={selectedDocumentId}
                agentContextDirectoryIds={agentContextDirectoryIds}
                agentContextDocumentIds={agentContextDocumentIds}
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

        {inspectorOpen && !isAgentPanelOpen && (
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
        {isAgentPanelOpen && (
          <>
            <div
              className={isAgentPanelResizing ? 'agent-panel-resizer active' : 'agent-panel-resizer'}
              role="separator"
              aria-orientation="vertical"
              aria-label="调整右侧智能问答栏宽度"
              aria-valuemin={AGENT_PANEL_WIDTH_MIN}
              aria-valuemax={AGENT_PANEL_WIDTH_MAX}
              aria-valuenow={agentPanelWidth}
              aria-valuetext={`${agentPanelWidth} 像素`}
              tabIndex={0}
              onMouseDown={(event) => {
                event.preventDefault();
                setIsAgentPanelResizing(true);
              }}
              onDoubleClick={() => {
                setAgentPanelWidth(DEFAULT_LAYOUT_SETTINGS.agentPanelWidth);
                void persistAgentPanelWidth(DEFAULT_LAYOUT_SETTINGS.agentPanelWidth);
              }}
              onKeyDown={resizeAgentPanelWithKeyboard}
            />
            <AgentPanel
            projectDetails={activeProject}
            contextSelections={agentContextSelections}
            settings={agentSettings}
            conversations={agentConversations}
            activeConversation={activeAgentConversation}
            isLoading={isAgentConversationLoading}
            onClose={() => setIsAgentPanelOpen(false)}
            onOpenSettings={openSettingsDialog}
            onRemoveContext={removeAgentContext}
            onResetContext={resetAgentContext}
            onAddContext={addAgentContext}
            onOpenDocument={openDocument}
            onLoginDocument={selectDocument}
            onCreateConversation={createAgentConversation}
            onSelectConversation={selectAgentConversation}
            onRenameConversation={renameAgentConversation}
            onDeleteConversation={deleteAgentConversation}
            onSend={sendAgentConversationQuestion}
            onEditMessage={editAgentConversationQuestion}
            onCancel={cancelAgentConversationRun}
            onRefresh={refreshAgentConversations}
            />
          </>
        )}
        <aside className="right-rail" aria-label="右侧面板">
          <button
            className={isAgentPanelOpen ? 'rail-button active' : 'rail-button'}
            type="button"
            title={isAgentPanelOpen ? '关闭智能问答' : '打开智能问答'}
            aria-label={isAgentPanelOpen ? '关闭智能问答' : '打开智能问答'}
            aria-pressed={isAgentPanelOpen}
            onClick={() => {
              setIsAgentPanelOpen((open) => {
                const nextOpen = !open;
                if (nextOpen) setInspectorOpen(false);
                return nextOpen;
              });
            }}
          >
            <Bot size={18} />
          </button>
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
            onClick={() => {
              if (isAgentPanelOpen) {
                setIsAgentPanelOpen(false);
                setInspectorPanelOpen(true);
                return;
              }
              setInspectorPanelOpen(!inspectorOpen);
            }}
          >
            <Clock size={18} />
          </button>
        </aside>
      </main>

      {contextMenu && activeProject && (
        <ContextMenu
          state={contextMenu}
          agentContextSelections={agentContextSelections}
          onAddAgentContext={addAgentContext}
          onResetAgentContext={resetAgentContext}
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

function ProjectSelection(props: {
  surface?: 'page' | 'panel';
  compact?: boolean;
  projects: ProjectInfo[];
  activeProjectId: string | null;
  workspacePath: string | null;
  errorMessage: string | null;
  returnProjectId: string | null;
  onOpenSettings: () => Promise<void>;
  onReturnToProject: (projectId: string) => Promise<void>;
  onCreateProject: () => Promise<void>;
  isCreateProjectFormOpen: boolean;
  projectNameDraft: string;
  isCreatingProject: boolean;
  onProjectNameChange: (value: string) => void;
  onSubmitCreateProject: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onCancelCreateProject: () => void;
  onOpenProject: (projectId: string) => Promise<void>;
}): JSX.Element {
  const returnProjectId = props.returnProjectId;
  const isPanelSurface = props.surface === 'panel';
  const createProjectButtonRef = useRef<HTMLButtonElement | null>(null);
  const createProjectFormId = isPanelSurface ? 'project-list-panel-create-project-form' : 'project-page-create-project-form';
  const workspaceDisplayPath = props.workspacePath ?? '未设置工作空间';
  const containerClassName = isPanelSurface
    ? 'project-list-panel'
    : props.compact
      ? 'project-page compact-project-page'
      : 'project-page';

  function cancelCreateProjectForm(): void {
    props.onCancelCreateProject();
    createProjectButtonRef.current?.focus();
  }

  function handleCreateProjectFormKeyDown(event: React.KeyboardEvent<HTMLFormElement>): void {
    if (event.key !== 'Escape' || props.isCreatingProject) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    cancelCreateProjectForm();
  }

  return (
    <div className={containerClassName}>
      {isPanelSurface ? (
        <div className="content-header">
          <div>
            <div className="section-title">项目列表</div>
            <div className="section-subtitle">选择、新建或切换当前工作空间中的项目</div>
          </div>
          <div className="header-actions">
            {returnProjectId && (
              <button
                className="icon-text-button"
                type="button"
                title="返回当前项目"
                aria-label="返回当前项目"
                onClick={() => void props.onReturnToProject(returnProjectId)}
              >
                <ArrowLeft size={16} />
                返回当前项目
              </button>
            )}
          </div>
        </div>
      ) : (
        <header className="project-page-header">
          <div className="project-page-title-row">
            {returnProjectId && (
              <button
                className="icon-text-button"
                type="button"
                title="返回当前项目"
                aria-label="返回当前项目"
                onClick={() => void props.onReturnToProject(returnProjectId)}
              >
                <ArrowLeft size={16} />
                返回当前项目
              </button>
            )}
            <div className="project-page-heading">
              <div className="section-title">项目文档管理</div>
              <div className="section-subtitle">选择项目进入文件树，或创建新的项目文档空间</div>
            </div>
          </div>
          <div className="header-actions">
            <button
              className="icon-text-button"
              type="button"
              title="设置"
              aria-label="设置"
              onClick={() => {
                void props.onOpenSettings();
              }}
            >
              <Settings size={16} />
              设置
            </button>
          </div>
        </header>
      )}

      {props.errorMessage && <div className="error-banner" role="alert">{props.errorMessage}</div>}
      {projectDocsClient.runtimeMode === 'browser-demo' && (
        <div className="info-banner" role="status">当前是浏览器演示模式：按钮可交互，但本地文件复制和资源管理器打开只在 Electron 客户端中生效。</div>
      )}

      <section className="project-toolbar">
        <button
          ref={createProjectButtonRef}
          className="primary-button"
          type="button"
          aria-expanded={props.isCreateProjectFormOpen}
          aria-controls={createProjectFormId}
          onClick={() => void props.onCreateProject()}
        >
          <Plus size={17} />
          新建项目
        </button>
      </section>

      {props.isCreateProjectFormOpen && (
        <form
          id={createProjectFormId}
          className="create-project-form"
          aria-busy={props.isCreatingProject}
          onSubmit={(event) => void props.onSubmitCreateProject(event)}
          onKeyDown={handleCreateProjectFormKeyDown}
        >
          <input
            autoFocus
            disabled={props.isCreatingProject}
            value={props.projectNameDraft}
            onChange={(event) => props.onProjectNameChange(event.target.value)}
            placeholder="输入项目名称"
          />
          <button className="primary-button" type="submit" disabled={props.isCreatingProject}>
            {props.isCreatingProject ? '创建中...' : '创建'}
          </button>
          <button className="ghost-button" type="button" disabled={props.isCreatingProject} onClick={cancelCreateProjectForm}>
            取消
          </button>
          {props.isCreatingProject && (
            <div className="form-status" role="status">
              正在创建项目...
            </div>
          )}
        </form>
      )}

      <section className="project-list">
        {props.projects.length === 0 ? (
          <div className="project-empty-state">
            <div className="project-empty-icon" aria-hidden="true">
              <FolderPlus size={22} />
            </div>
            <div className="project-empty-copy">
              <div className="project-empty-title">还没有项目</div>
              <div className="project-empty-description">新建项目后会自动生成阶段目录。</div>
            </div>
            <div className="project-empty-path" title={workspaceDisplayPath}>
              {workspaceDisplayPath}
            </div>
            <div className="project-empty-stage-list" aria-label="默认阶段目录">
              <span>需求</span>
              <span>开发</span>
              <span>测试</span>
              <span>运维</span>
            </div>
            <button
              className="ghost-button project-empty-secondary-action"
              type="button"
              onClick={() => {
                void props.onOpenSettings();
              }}
            >
              选择工作空间
            </button>
          </div>
        ) : (
          props.projects.map((project) => (
            <button
              className={project.id === props.activeProjectId ? 'project-card active' : 'project-card'}
              type="button"
              key={project.id}
              aria-current={project.id === props.activeProjectId ? 'page' : undefined}
              onClick={() => void props.onOpenProject(project.id)}
            >
              <span>{project.name}</span>
              {project.id === props.activeProjectId && (
                <span className="project-card-status">当前项目</span>
              )}
              <small>{project.path}</small>
            </button>
          ))
        )}
      </section>
    </div>
  );
}

function ModalDialogShell(props: {
  className: string;
  titleId: string;
  describedByIds?: string;
  isSubmitting: boolean;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onCancel: () => void;
  children: React.ReactNode;
}): JSX.Element {
  const dialogRef = useRef<HTMLFormElement | null>(null);
  const previouslyFocusedElementRef = useRef<HTMLElement | null>(null);

  function restorePreviouslyFocusedElement(): void {
    if (previouslyFocusedElementRef.current?.isConnected) {
      previouslyFocusedElementRef.current.focus();
    }
  }

  useEffect(() => {
    previouslyFocusedElementRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!dialogRef.current || dialogRef.current.contains(document.activeElement)) {
      return () => {
        restorePreviouslyFocusedElement();
      };
    }

    const initialFocusElement = getModalFocusableElements(dialogRef.current)[0];
    if (initialFocusElement) {
      initialFocusElement.focus();
    } else {
      dialogRef.current.focus();
    }

    return () => {
      restorePreviouslyFocusedElement();
    };
  }, []);

  function handleBackdropMouseDown(): void {
    if (!props.isSubmitting) {
      props.onCancel();
    }
  }

  function handleKeyDownCapture(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Tab') {
      trapModalFocus(event, dialogRef.current);
      return;
    }

    if (event.key !== 'Escape' || props.isSubmitting) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    props.onCancel();
  }

  return (
    <div className="modal-backdrop" onMouseDown={handleBackdropMouseDown} onKeyDownCapture={handleKeyDownCapture}>
      <form
        ref={dialogRef}
        className={props.className}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.titleId}
        aria-describedby={props.describedByIds}
        tabIndex={-1}
        onSubmit={(event) => void props.onSubmit(event)}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {props.children}
      </form>
    </div>
  );
}

function getModalFocusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR)).filter((element) => {
    if (element.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    return element.offsetParent !== null || element === document.activeElement;
  });
}

function trapModalFocus(event: React.KeyboardEvent<HTMLElement>, dialog: HTMLElement | null): void {
  if (!dialog) {
    return;
  }

  const focusableElements = getModalFocusableElements(dialog);
  const firstElement = focusableElements[0];
  const lastElement = focusableElements.at(-1);

  if (!firstElement || !lastElement) {
    event.preventDefault();
    dialog.focus();
    return;
  }

  if (!dialog.contains(document.activeElement)) {
    event.preventDefault();
    firstElement.focus();
    return;
  }

  if (event.shiftKey && document.activeElement === firstElement) {
    event.preventDefault();
    lastElement.focus();
    return;
  }

  if (!event.shiftKey && document.activeElement === lastElement) {
    event.preventDefault();
    firstElement.focus();
  }
}

function SettingsDialog(props: {
  settings: WorkspaceSettings;
  shortcutDraft: string;
  layoutModeDraft: AppLayoutMode;
  edgeSnapEnabledDraft: boolean;
  agentSettings: AgentSettings;
  agentProviderDraft: AgentProviderType;
  agentBaseUrlDraft: string;
  agentModelDraft: string;
  agentApiKeyDraft: string;
  errorMessage: string | null;
  isSubmitting: boolean;
  onShortcutChange: (value: string) => void;
  onLayoutModeChange: (value: AppLayoutMode) => void;
  onEdgeSnapEnabledChange: (value: boolean) => void;
  onAgentProviderChange: (value: AgentProviderType) => void;
  onAgentBaseUrlChange: (value: string) => void;
  onAgentModelChange: (value: string) => void;
  onAgentApiKeyChange: (value: string) => void;
  onShortcutCaptureError: (message: string | null) => void;
  onChooseWorkspace: () => Promise<void>;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onCancel: () => void;
}): JSX.Element {
  const workspacePath = props.settings.workspacePath ?? '未设置工作空间';
  const normalModeRadioRef = useRef<HTMLButtonElement | null>(null);
  const simpleModeRadioRef = useRef<HTMLButtonElement | null>(null);

  function captureShortcut(event: React.KeyboardEvent<HTMLInputElement>): void {
    event.preventDefault();
    event.stopPropagation();

    const shortcut = acceleratorFromKeyboardEvent(event);
    if (shortcut) {
      props.onShortcutChange(shortcut);
      return;
    }

    if (!isModifierOnlyKey(event.key)) {
      props.onShortcutCaptureError('请同时按下 Ctrl、Alt 或 Shift 等组合键');
    }
  }

  function focusLayoutModeRadio(mode: AppLayoutMode): void {
    const radioRef = mode === 'normal' ? normalModeRadioRef : simpleModeRadioRef;

    window.requestAnimationFrame(() => {
      radioRef.current?.focus();
    });
  }

  function updateLayoutModeDraft(mode: AppLayoutMode): void {
    if (props.isSubmitting) {
      return;
    }

    props.onLayoutModeChange(mode);
    focusLayoutModeRadio(mode);
  }

  function handleLayoutModeRadioKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    let nextMode: AppLayoutMode | null = null;

    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextMode = props.layoutModeDraft === 'normal' ? 'simple' : 'normal';
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextMode = props.layoutModeDraft === 'simple' ? 'normal' : 'simple';
    } else if (event.key === 'Home') {
      nextMode = 'normal';
    } else if (event.key === 'End') {
      nextMode = 'simple';
    }

    if (!nextMode) {
      return;
    }

    event.preventDefault();
    updateLayoutModeDraft(nextMode);
  }

  return (
    <ModalDialogShell
      className="settings-dialog"
      titleId="settings-dialog-title"
      describedByIds={props.errorMessage ? 'settings-dialog-error' : undefined}
      isSubmitting={props.isSubmitting}
      onSubmit={props.onSubmit}
      onCancel={props.onCancel}
    >
        <div className="dialog-title" id="settings-dialog-title">设置</div>

        <section className="settings-section">
          <div className="settings-section-header">
            <div>
              <div className="settings-section-title">工作空间</div>
              <div className="settings-section-description">项目列表和项目文件会保存到该目录下。</div>
            </div>
            <button
              className="ghost-button"
              type="button"
              disabled={props.isSubmitting}
              onClick={() => void props.onChooseWorkspace()}
            >
              更换
            </button>
          </div>
          <div className="settings-readonly-value" title={workspacePath}>
            {workspacePath}
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section-title">快捷键</div>
          <div className="settings-section-description">用于呼出或隐藏项目文档管理窗口。</div>
          <label className="dialog-field">
            <span>窗口快捷键</span>
            <input
              autoFocus
              readOnly
              disabled={props.isSubmitting}
              value={props.shortcutDraft}
              onFocus={(event) => event.currentTarget.select()}
              onKeyDown={captureShortcut}
              placeholder="CommandOrControl+Alt+D"
            />
          </label>
        </section>

        <section className="settings-section">
          <div className="settings-section-title">显示模式</div>
          <div className="settings-section-description">正常模式用于完整管理，简易模式会收敛为可快速唤出的浮动工具窗，只保留文件树并直接打开文件。</div>
          <div className="settings-segmented" role="radiogroup" aria-label="显示模式" onKeyDown={handleLayoutModeRadioKeyDown}>
            <button
              ref={normalModeRadioRef}
              className={props.layoutModeDraft === 'normal' ? 'settings-segment active' : 'settings-segment'}
              type="button"
              role="radio"
              aria-checked={props.layoutModeDraft === 'normal'}
              tabIndex={props.layoutModeDraft === 'normal' ? 0 : -1}
              disabled={props.isSubmitting}
              onClick={() => updateLayoutModeDraft('normal')}
            >
              正常模式
            </button>
            <button
              ref={simpleModeRadioRef}
              className={props.layoutModeDraft === 'simple' ? 'settings-segment active' : 'settings-segment'}
              type="button"
              role="radio"
              aria-checked={props.layoutModeDraft === 'simple'}
              tabIndex={props.layoutModeDraft === 'simple' ? 0 : -1}
              disabled={props.isSubmitting}
              onClick={() => updateLayoutModeDraft('simple')}
            >
              简易模式
            </button>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section-title">屏幕边缘吸附</div>
          <div className="settings-section-description">
            开启后，简易模式窗口失去焦点时会收起为屏幕边缘的细条，鼠标悬停即可平滑展开。
          </div>
          <div className="settings-segmented" role="radiogroup" aria-label="屏幕边缘吸附">
            <button
              className={props.edgeSnapEnabledDraft ? 'settings-segment active' : 'settings-segment'}
              type="button"
              role="radio"
              aria-checked={props.edgeSnapEnabledDraft}
              disabled={props.isSubmitting}
              onClick={() => props.onEdgeSnapEnabledChange(true)}
            >
              开启
            </button>
            <button
              className={props.edgeSnapEnabledDraft ? 'settings-segment' : 'settings-segment active'}
              type="button"
              role="radio"
              aria-checked={!props.edgeSnapEnabledDraft}
              disabled={props.isSubmitting}
              onClick={() => props.onEdgeSnapEnabledChange(false)}
            >
              关闭
            </button>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section-title">智能问答 API</div>
          <div className="settings-section-description">
            支持 OpenAI、DeepSeek、Kimi 和自定义 OpenAI-compatible 接口。API 密钥由系统加密保存，不会暴露给页面。
          </div>
          <div className="settings-provider-grid" role="radiogroup" aria-label="模型供应商">
            {(Object.keys(AGENT_PROVIDER_PRESETS) as AgentProviderType[]).map((provider) => {
              const preset = AGENT_PROVIDER_PRESETS[provider];
              return (
                <button
                  className={props.agentProviderDraft === provider ? 'settings-provider active' : 'settings-provider'}
                  type="button"
                  role="radio"
                  aria-checked={props.agentProviderDraft === provider}
                  disabled={props.isSubmitting}
                  key={provider}
                  onClick={() => props.onAgentProviderChange(provider)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <label className="dialog-field">
            <span>API 地址</span>
            <input
              value={props.agentBaseUrlDraft}
              disabled={props.isSubmitting}
              placeholder="https://api.openai.com/v1"
              onChange={(event) => props.onAgentBaseUrlChange(event.target.value)}
            />
          </label>
          <label className="dialog-field">
            <span>模型</span>
            <input
              value={props.agentModelDraft}
              disabled={props.isSubmitting}
              placeholder="gpt-4.1-mini"
              onChange={(event) => props.onAgentModelChange(event.target.value)}
            />
          </label>
          <label className="dialog-field">
            <span>API 密钥</span>
            <input
              type="password"
              value={props.agentApiKeyDraft}
              disabled={props.isSubmitting}
              placeholder={props.agentSettings.apiKeyConfigured ? '已配置；留空表示保持不变' : '输入 API 密钥'}
              autoComplete="off"
              onChange={(event) => props.onAgentApiKeyChange(event.target.value)}
            />
          </label>
        </section>

        {props.errorMessage && <div className="dialog-error" id="settings-dialog-error" role="alert">{props.errorMessage}</div>}

        <div className="dialog-actions">
          <button className="ghost-button" type="button" disabled={props.isSubmitting} onClick={props.onCancel}>
            取消
          </button>
          <button className="primary-button" type="submit" disabled={props.isSubmitting}>
            保存
          </button>
        </div>
    </ModalDialogShell>
  );
}

function isModifierOnlyKey(key: string): boolean {
  return key === 'Alt' || key === 'Control' || key === 'Meta' || key === 'OS' || key === 'Shift';
}

function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tagName = target.tagName.toLowerCase();
  return target.isContentEditable || tagName === 'input' || tagName === 'textarea' || tagName === 'select';
}

function focusTreeItem(event: React.KeyboardEvent<HTMLButtonElement>, targetIndex: number): boolean {
  const treeItems = Array.from(
    event.currentTarget
      .closest('[role="tree"]')
      ?.querySelectorAll<HTMLButtonElement>('.tree-item-control') ?? []
  );
  const nextItem = treeItems[targetIndex];

  if (!nextItem) {
    return false;
  }

  event.preventDefault();
  event.stopPropagation();
  nextItem.focus();
  return true;
}

function handleTreeItemFocusNavigation(event: React.KeyboardEvent<HTMLButtonElement>): boolean {
  const treeItems = Array.from(
    event.currentTarget
      .closest('[role="tree"]')
      ?.querySelectorAll<HTMLButtonElement>('.tree-item-control') ?? []
  );
  const currentIndex = treeItems.indexOf(event.currentTarget);

  if (currentIndex === -1) {
    return false;
  }

  if (event.key === 'ArrowDown') {
    return focusTreeItem(event, Math.min(currentIndex + 1, treeItems.length - 1));
  }

  if (event.key === 'ArrowUp') {
    return focusTreeItem(event, Math.max(currentIndex - 1, 0));
  }

  if (event.key === 'Home') {
    return focusTreeItem(event, 0);
  }

  if (event.key === 'End') {
    return focusTreeItem(event, treeItems.length - 1);
  }

  return false;
}

function isKeyboardContextMenuEvent(event: React.KeyboardEvent<HTMLElement>): boolean {
  return event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
}

function createKeyboardContextMenuEvent(event: React.KeyboardEvent<HTMLElement>): TreeContextMenuEvent {
  const targetBounds = event.currentTarget.getBoundingClientRect();

  return {
    clientX: Math.round(targetBounds.left + targetBounds.width / 2),
    clientY: Math.round(targetBounds.top + targetBounds.height / 2),
    preventDefault: () => event.preventDefault(),
    stopPropagation: () => event.stopPropagation()
  };
}

function openKeyboardContextMenu(
  event: React.KeyboardEvent<HTMLElement>,
  openMenu: (contextMenuEvent: TreeContextMenuEvent) => void
): boolean {
  if (!isKeyboardContextMenuEvent(event)) {
    return false;
  }

  openMenu(createKeyboardContextMenuEvent(event));
  return true;
}

function DirectoryTree(props: {
  nodes: TreeNode[];
  documents: DocumentItem[];
  searchQuery?: string;
  searchCollapsedDirectoryIds?: Set<string>;
  selectedDirectoryId: string | null;
  selectedDocumentId: string | null;
  agentContextDirectoryIds: ReadonlySet<string>;
  agentContextDocumentIds: ReadonlySet<string>;
  expandedDirectoryIds: Set<string>;
  dropTargetDirectoryId: string | null;
  draggedDocumentId: string | null;
  recentlyAddedDirectoryIds: ReadonlySet<string>;
  recentlyAddedDocumentIds: ReadonlySet<string>;
  onSelect: (directoryId: string) => Promise<void>;
  onToggleExpanded: (directoryId: string) => void;
  onSelectDocument: (documentId: string) => Promise<void>;
  onOpenDocument: (documentId: string) => Promise<void>;
  onContextMenu: (event: TreeContextMenuEvent, node: TreeNode) => void;
  onDocumentContextMenu: (event: TreeContextMenuEvent, document: DocumentItem) => void;
  onBlankContextMenu: (event: TreeContextMenuEvent) => void;
  onDragOverDirectory: (event: React.DragEvent, node: TreeNode) => void;
  onDragLeaveDirectory: (event: React.DragEvent, node: TreeNode) => void;
  onDropOnDirectory: (event: React.DragEvent, node: TreeNode) => Promise<void>;
  onDragStartDocument: (event: React.DragEvent, document: DocumentItem) => void;
  onDragEndDocument: () => void;
}): JSX.Element {
  const isSearchingTree = Boolean(props.searchQuery?.trim());
  const searchResult = filterDirectoryTreeForSearch(props.nodes, props.documents, props.searchQuery ?? '');
  const treeNodes = isSearchingTree ? searchResult.nodes : props.nodes;
  const treeDocuments = isSearchingTree ? searchResult.documents : props.documents;
  const expandedDirectoryIds = resolveDirectoryTreeExpandedIds(
    isSearchingTree,
    props.expandedDirectoryIds,
    searchResult.expandedDirectoryIds,
    props.searchCollapsedDirectoryIds ?? new Set<string>(),
    props.nodes
  );
  const rootNodes = treeNodes
    .filter((node) => node.parentId === null)
    .sort(compareTreeDirectories);

  return (
    <div className="directory-tree" role="tree" aria-label="项目文件树" onContextMenu={props.onBlankContextMenu}>
      {rootNodes.length === 0 ? (
        <div className="directory-tree-empty" role="note">
          {isSearchingTree ? '没有匹配的目录或文档' : '当前项目还没有目录'}
        </div>
      ) : (
        rootNodes.map((node) => (
          <DirectoryNodeView
            key={node.id}
            node={node}
            level={0}
            {...props}
            nodes={treeNodes}
            documents={treeDocuments}
            expandedDirectoryIds={expandedDirectoryIds}
          />
        ))
      )}
    </div>
  );
}

function DirectoryNodeView(props: {
  nodes: TreeNode[];
  documents: DocumentItem[];
  node: TreeNode;
  level: number;
  searchQuery?: string;
  selectedDirectoryId: string | null;
  selectedDocumentId: string | null;
  agentContextDirectoryIds: ReadonlySet<string>;
  agentContextDocumentIds: ReadonlySet<string>;
  expandedDirectoryIds: Set<string>;
  dropTargetDirectoryId: string | null;
  draggedDocumentId: string | null;
  recentlyAddedDirectoryIds: ReadonlySet<string>;
  recentlyAddedDocumentIds: ReadonlySet<string>;
  onSelect: (directoryId: string) => Promise<void>;
  onToggleExpanded: (directoryId: string) => void;
  onSelectDocument: (documentId: string) => Promise<void>;
  onOpenDocument: (documentId: string) => Promise<void>;
  onContextMenu: (event: TreeContextMenuEvent, node: TreeNode) => void;
  onDocumentContextMenu: (event: TreeContextMenuEvent, document: DocumentItem) => void;
  onBlankContextMenu: (event: TreeContextMenuEvent) => void;
  onDragOverDirectory: (event: React.DragEvent, node: TreeNode) => void;
  onDragLeaveDirectory: (event: React.DragEvent, node: TreeNode) => void;
  onDropOnDirectory: (event: React.DragEvent, node: TreeNode) => Promise<void>;
  onDragStartDocument: (event: React.DragEvent, document: DocumentItem) => void;
  onDragEndDocument: () => void;
}): JSX.Element {
  const children = props.nodes
    .filter((node) => node.parentId === props.node.id)
    .sort(compareTreeDirectories);
  const documents = props.documents
    .filter((document) => document.directoryId === props.node.id)
    .sort(compareTreeDocuments);
  const isSelected = props.selectedDirectoryId === props.node.id;
  const isInAgentContext = props.agentContextDirectoryIds.has(props.node.id);
  const isRecentlyAdded = props.recentlyAddedDirectoryIds.has(props.node.id);
  const isDropTarget = props.dropTargetDirectoryId === props.node.id;
  const draggedDocument = props.draggedDocumentId
    ? props.documents.find((document) => document.id === props.draggedDocumentId) ?? null
    : null;
  const isWritableDropTarget = draggedDocument
    ? canMoveDocumentToDirectory(draggedDocument, props.node)
    : canAcceptDropOnDirectory(props.node);
  const isExpanded = props.expandedDirectoryIds.has(props.node.id);
  const hasChildren = children.length > 0 || documents.length > 0;
  const className = [
    'tree-node',
    'tree-item-control',
    props.level === 0 ? 'tree-root' : null,
    isSelected ? 'selected' : null,
    isInAgentContext ? 'agent-context' : null,
    isRecentlyAdded ? 'recently-added' : null,
    isDropTarget && isWritableDropTarget ? 'drop-target' : null,
    isDropTarget && !isWritableDropTarget ? 'drop-blocked' : null
  ]
    .filter(Boolean)
    .join(' ');

  function handleDirectoryTreeItemKeyDown(event: React.KeyboardEvent<HTMLButtonElement>): void {
    if (openKeyboardContextMenu(event, (contextMenuEvent) => props.onContextMenu(contextMenuEvent, props.node))) {
      return;
    }

    if (handleTreeItemFocusNavigation(event)) {
      return;
    }

    if (!hasChildren) {
      return;
    }

    if (event.key === 'ArrowRight' && !isExpanded) {
      event.preventDefault();
      props.onToggleExpanded(props.node.id);
      return;
    }

    if (event.key === 'ArrowLeft' && isExpanded) {
      event.preventDefault();
      props.onToggleExpanded(props.node.id);
    }
  }

  function handleDocumentTreeItemKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    document: DocumentItem
  ): void {
    if (openKeyboardContextMenu(event, (contextMenuEvent) => props.onDocumentContextMenu(contextMenuEvent, document))) {
      return;
    }

    handleTreeItemFocusNavigation(event);
  }

  return (
    <div className="tree-branch" role="none">
      <button
        className={className}
        type="button"
        role="treeitem"
        aria-level={props.level + 1}
        aria-expanded={hasChildren ? isExpanded : undefined}
        aria-selected={isSelected}
        data-tree-item-id={props.node.id}
        data-tree-item-kind="directory"
        onClick={() => void props.onSelect(props.node.id)}
        onKeyDown={handleDirectoryTreeItemKeyDown}
        onContextMenu={(event) => props.onContextMenu(event, props.node)}
        onDragOver={(event) => props.onDragOverDirectory(event, props.node)}
        onDragLeave={(event) => props.onDragLeaveDirectory(event, props.node)}
        onDrop={(event) => void props.onDropOnDirectory(event, props.node)}
      >
        <span
          className={`chevron-toggle ${hasChildren ? 'visible' : ''} ${isExpanded ? 'expanded' : ''}`}
          onClick={(event) => {
            event.stopPropagation();
            if (hasChildren) {
              props.onToggleExpanded(props.node.id);
            }
          }}
        >
          <ChevronRight size={14} />
        </span>
        {isExpanded ? <FolderOpen size={15} /> : <Folder size={15} />}
        <span className="tree-item-label">{props.node.name}</span>
        {isInAgentContext && <span className="tree-agent-badge" title="已添加到智能问答上下文">AI</span>}
        {isRecentlyAdded && <span className="tree-new-badge">新</span>}
      </button>
      {isExpanded && (
        <div className="tree-children" role="group">
          {children.map((child) => (
            <DirectoryNodeView key={child.id} {...props} node={child} level={props.level + 1} />
          ))}
          {documents.map((document) => {
            const isDocumentSelected = props.selectedDocumentId === document.id;
            const isDocumentInAgentContext = props.agentContextDocumentIds.has(document.id);
            const isDocumentRecentlyAdded = props.recentlyAddedDocumentIds.has(document.id);
            const documentClassName = [
              'tree-document',
              'tree-item-control',
              isDocumentSelected ? 'selected' : null,
              isDocumentInAgentContext ? 'agent-context' : null,
              isDocumentRecentlyAdded ? 'recently-added' : null
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <button
                className={documentClassName}
                key={document.id}
                type="button"
                draggable={document.storageType !== 'RemoteFile'}
                role="treeitem"
                aria-level={props.level + 2}
                aria-selected={isDocumentSelected}
                data-tree-item-id={document.id}
                data-tree-item-kind="document"
                title={documentDisplayName(document)}
                onClick={() => void props.onSelectDocument(document.id)}
                onDoubleClick={() => void props.onOpenDocument(document.id)}
                onKeyDown={(event) => handleDocumentTreeItemKeyDown(event, document)}
                onContextMenu={(event) => props.onDocumentContextMenu(event, document)}
                onDragStart={(event) => props.onDragStartDocument(event, document)}
                onDragEnd={props.onDragEndDocument}
              >
                <span className="tree-item-spacer" aria-hidden="true" />
                <FileText size={14} />
                <span className="tree-item-label">{documentDisplayName(document)}</span>
                {isDocumentInAgentContext && <span className="tree-agent-badge" title="已添加到智能问答上下文">AI</span>}
                {isDocumentRecentlyAdded && <span className="tree-new-badge">新</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DocumentTabs(props: {
  documents: DocumentItem[];
  activeDocumentId: string | null;
  isBatchMenuOpen: boolean;
  batchMenuPosition: DocumentTabBatchMenuPosition | null;
  onActivateDocumentTab: (documentId: string) => Promise<void>;
  onCloseDocumentTab: (documentId: string) => Promise<void>;
  onDocumentTabContextMenu: (event: ContextMenuTriggerEvent, documentId: string) => void;
  onCloseAllDocumentTabs: () => void;
  onCloseOtherDocumentTabs: () => Promise<void>;
  onCloseDocumentTabsToRight: () => Promise<void>;
  onCloseBatchMenu: () => void;
}): JSX.Element {
  const hasBatchMenuTarget = Boolean(props.batchMenuPosition);
  const batchMenuRef = useRef<HTMLDivElement | null>(null);
  const batchMenuStyle = props.batchMenuPosition
    ? { left: props.batchMenuPosition.x, top: props.batchMenuPosition.y }
    : undefined;

  useEffect(() => {
    if (props.isBatchMenuOpen) {
      focusFirstMenuItem(batchMenuRef.current);
    }
  }, [props.isBatchMenuOpen, props.batchMenuPosition]);

  function handleBatchMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (focusMenuItem(event)) {
      return;
    }

    if (event.key !== 'Escape') {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    props.onCloseBatchMenu();
  }

  function openDocumentTabKeyboardBatchMenu(
    event: React.KeyboardEvent<HTMLButtonElement>,
    documentId: string
  ): boolean {
    if (!isKeyboardContextMenuEvent(event)) {
      return false;
    }

    const targetBounds = event.currentTarget.getBoundingClientRect();
    const contextMenuEvent: ContextMenuTriggerEvent = {
      clientX: Math.round(targetBounds.left + targetBounds.width / 2),
      clientY: Math.round(targetBounds.top + targetBounds.height / 2),
      preventDefault: () => event.preventDefault(),
      stopPropagation: () => event.stopPropagation()
    };

    props.onDocumentTabContextMenu(contextMenuEvent, documentId);
    return true;
  }

  function handleDocumentTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, documentId: string): void {
    if (openDocumentTabKeyboardBatchMenu(event, documentId)) {
      return;
    }

    const currentIndex = props.documents.findIndex((document) => document.id === documentId);
    if (currentIndex === -1) {
      return;
    }

    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % props.documents.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + props.documents.length) % props.documents.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = props.documents.length - 1;
    }

    if (nextIndex === null || nextIndex === currentIndex) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const tabButtons = Array.from(
      event.currentTarget
        .closest('.document-tabs-strip')
        ?.querySelectorAll<HTMLButtonElement>('.document-tab-main') ?? []
    );
    void props.onActivateDocumentTab(props.documents[nextIndex].id);
    window.requestAnimationFrame(() => {
      tabButtons[nextIndex]?.focus();
    });
  }

  function closeDocumentTabFromButton(event: React.MouseEvent<HTMLButtonElement>, documentId: string): void {
    const tabStrip = event.currentTarget.closest('.document-tabs-strip');
    const currentIndex = props.documents.findIndex((document) => document.id === documentId);
    const nextDocumentId =
      currentIndex === -1
        ? null
        : props.documents[currentIndex + 1]?.id ?? props.documents[currentIndex - 1]?.id ?? null;

    void props.onCloseDocumentTab(documentId).finally(() => {
      if (!nextDocumentId) {
        return;
      }

      window.requestAnimationFrame(() => {
        const tabButtons = Array.from(
          tabStrip?.querySelectorAll<HTMLButtonElement>('.document-tab-main') ?? []
        );
        tabButtons.find((button) => button.dataset.documentId === nextDocumentId)?.focus();
      });
    });
  }

  return (
    <div className="document-tabs" aria-label="已打开文档">
      <div className="document-tabs-strip" role="tablist">
        {props.documents.map((document) => {
          const isActive = document.id === props.activeDocumentId;
          return (
            <div
              className={isActive ? 'document-tab active' : 'document-tab'}
              key={document.id}
              onContextMenu={(event) => props.onDocumentTabContextMenu(event, document.id)}
            >
              <button
                className="document-tab-main"
                type="button"
                role="tab"
                data-document-id={document.id}
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                title={documentDisplayName(document)}
                onClick={() => void props.onActivateDocumentTab(document.id)}
                onKeyDown={(event) => handleDocumentTabKeyDown(event, document.id)}
              >
                <FileText size={14} />
                <span>{documentDisplayName(document)}</span>
              </button>
              <button
                className="document-tab-close"
                type="button"
                title="关闭"
                aria-label={`关闭 ${documentDisplayName(document)}`}
                onClick={(event) => closeDocumentTabFromButton(event, document.id)}
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
      {props.isBatchMenuOpen && (
        <div
          className="document-tab-batch-menu"
          ref={batchMenuRef}
          role="menu"
          aria-label="标签页批量操作"
          style={batchMenuStyle}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={handleBatchMenuKeyDown}
        >
          <div className="document-tab-batch-title">批量操作</div>
          <button type="button" role="menuitem" onClick={props.onCloseAllDocumentTabs}>
            关闭全部
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!hasBatchMenuTarget || props.documents.length <= 1}
            onClick={() => void props.onCloseOtherDocumentTabs()}
          >
            关闭其他
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!hasBatchMenuTarget}
            onClick={() => void props.onCloseDocumentTabsToRight()}
          >
            关闭右侧
          </button>
        </div>
      )}
    </div>
  );
}

function getEnabledMenuItems(menu: HTMLElement): HTMLElement[] {
  return Array.from(menu.querySelectorAll<HTMLElement>(':scope > [role="menuitem"]')).filter(
    (item) => !(item instanceof HTMLButtonElement && item.disabled)
  );
}

function focusFirstMenuItem(menu: HTMLElement | null): void {
  if (!menu) {
    return;
  }

  getEnabledMenuItems(menu)[0]?.focus();
}

function focusMenuItem(event: React.KeyboardEvent<HTMLDivElement>): boolean {
  let targetIndex: number | null = null;
  if (event.key === 'ArrowDown') {
    targetIndex = 0;
  } else if (event.key === 'ArrowUp') {
    targetIndex = -1;
  } else if (event.key === 'Home') {
    targetIndex = 0;
  } else if (event.key === 'End') {
    targetIndex = -1;
  }

  if (targetIndex === null) {
    return false;
  }

  const menuItems = getEnabledMenuItems(event.currentTarget);

  if (menuItems.length === 0) {
    return false;
  }

  const activeIndex = menuItems.findIndex((item) => item === document.activeElement || item.contains(document.activeElement));
  if (event.key === 'ArrowDown') {
    targetIndex = activeIndex === -1 ? 0 : (activeIndex + 1) % menuItems.length;
  } else if (event.key === 'ArrowUp') {
    targetIndex = activeIndex === -1 ? menuItems.length - 1 : (activeIndex - 1 + menuItems.length) % menuItems.length;
  } else if (event.key === 'End') {
    targetIndex = menuItems.length - 1;
  }

  event.preventDefault();
  event.stopPropagation();
  menuItems[targetIndex]?.focus();
  return true;
}

function SearchBox(props: {
  inputRef: React.Ref<HTMLInputElement>;
  query: string;
  'aria-label': string;
  placeholder: string;
  onQueryChange: (query: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onClear: () => void;
}): JSX.Element {
  return (
    <div className={props.query ? 'search-box searching' : 'search-box'}>
      <Search size={16} />
      <input
        ref={props.inputRef}
        value={props.query}
        aria-label={props['aria-label']}
        onChange={(event) => props.onQueryChange(event.target.value)}
        onKeyDown={props.onKeyDown}
        placeholder={props.placeholder}
      />
      {props.query && (
        <button className="search-clear-button" type="button" title="清空搜索" aria-label="清空搜索" onClick={props.onClear}>
          <X size={14} />
        </button>
      )}
    </div>
  );
}

function SearchResultsList(props: {
  documents: DocumentItem[];
  onSelect: (documentId: string) => Promise<void>;
  onOpen: (documentId: string) => Promise<void>;
}): JSX.Element {
  if (props.documents.length === 0) {
    return (
      <div className="empty-state inline">
        <Search size={32} />
        <div>没有匹配的文档</div>
        <small>可以按标题、标签、备注、路径或 URL 搜索。</small>
      </div>
    );
  }

  return (
    <div className="search-results" role="list">
      {props.documents.map((document) => (
        <div
          className="search-result-item"
          key={document.id}
          role="listitem"
        >
          <FileText size={16} />
          <button className="search-result-main" type="button" onClick={() => void props.onSelect(document.id)}>
            <strong>{documentDisplayName(document)}</strong>
            <small>{document.url ?? document.projectRelativePath}</small>
          </button>
          <span className="search-result-type">{documentStorageDisplayLabel(document)}</span>
          <button
            className="icon-text-button search-result-action"
            type="button"
            title={`打开 ${documentDisplayName(document)}`}
            aria-label={`打开 ${documentDisplayName(document)}`}
            onClick={(event) => {
              event.stopPropagation();
              void props.onOpen(document.id);
            }}
          >
            打开
          </button>
        </div>
      ))}
    </div>
  );
}

function ContentViewer(props: {
  selectedDirectory: TreeNode | null;
  selectedDocument: DocumentItem | null;
  preview: DocumentPreview | null;
  isPreviewLoading: boolean;
  documentDetailsOpen: boolean;
  documents: DocumentItem[];
  treeNodes: TreeNode[];
  onOpenDocument: (documentId: string) => Promise<void>;
  onOpenDocumentInExplorer: (documentId: string) => Promise<void>;
  onToggleFavorite: (documentId: string) => Promise<void>;
  onDocumentDetailsOpenChange: (open: boolean) => void;
}): JSX.Element {
  const selectedDocument = props.selectedDocument;
  if (!selectedDocument) {
    return (
      <DirectoryOverview
        selectedDirectory={props.selectedDirectory}
        documents={props.documents}
        treeNodes={props.treeNodes}
      />
    );
  }

  return (
    <div className={props.documentDetailsOpen ? 'content-viewer' : 'content-viewer detail-collapsed'}>
      <section className="document-preview">
        {renderDocumentPreview(props.preview, props.isPreviewLoading)}
      </section>
      {props.documentDetailsOpen && (
        <aside id={DOCUMENT_DETAIL_PANEL_ID} className="document-detail-panel">
          <div className="panel-title-row">
            <div className="detail-title">{documentDisplayName(selectedDocument)}</div>
            <button
              className="icon-button panel-toggle-button"
              type="button"
              title="最小化文档详情"
              aria-label="最小化文档详情"
              onClick={() => props.onDocumentDetailsOpenChange(false)}
            >
              <PanelRightClose size={16} />
            </button>
          </div>
          <div className="detail-actions">
            <button className="primary-button" type="button" onClick={() => void props.onOpenDocument(selectedDocument.id)}>
              打开
            </button>
            <button className="ghost-button" type="button" onClick={() => void props.onOpenDocumentInExplorer(selectedDocument.id)}>
              文件位置
            </button>
            <button className="ghost-button" type="button" onClick={() => void props.onToggleFavorite(selectedDocument.id)}>
              {selectedDocument.favorite ? '取消收藏' : '收藏'}
            </button>
          </div>
          <DocumentMeta document={selectedDocument} />
        </aside>
      )}
    </div>
  );
}

function DirectoryOverview(props: {
  selectedDirectory: TreeNode | null;
  documents: DocumentItem[];
  treeNodes: TreeNode[];
}): JSX.Element {
  if (!props.selectedDirectory) {
    return (
      <div className="empty-state inline">
        <FolderOpen size={32} />
        <div>请选择目录或文档</div>
      </div>
    );
  }

  const childDirectoryCount = props.treeNodes.filter((node) => node.parentId === props.selectedDirectory?.id).length;
  const documentCount = props.documents.filter((document) => document.directoryId === props.selectedDirectory?.id).length;
  const recentDocuments = props.documents
    .filter((document) => document.directoryId === props.selectedDirectory?.id)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, 5);

  return (
    <div className="directory-overview">
      <div className="overview-metrics">
        <div>
          <span>子目录</span>
          <strong>{childDirectoryCount}</strong>
        </div>
        <div>
          <span>文档</span>
          <strong>{documentCount}</strong>
        </div>
      </div>
      <div className="overview-section">
        <div className="inspector-title">目录路径</div>
        <div className="path-text">{props.selectedDirectory.remotePath ?? props.selectedDirectory.relativePath}</div>
      </div>
      <div className="overview-section">
        <div className="inspector-title">最近更新</div>
        {recentDocuments.length === 0 ? (
          <div className="empty-hint">当前目录暂无文档</div>
        ) : (
          recentDocuments.map((document) => (
            <div className="overview-document" key={document.id}>
              <FileText size={15} />
              <span>{documentDisplayName(document)}</span>
              <small>{formatDateTime(document.updatedAt)}</small>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function OnlineDocumentNativeView(props: { preview: DocumentPreview }): JSX.Element {
  const [onlineDocumentUrl, setOnlineDocumentUrl] = useState<string>(props.preview.url ?? '');
  const [webviewStatus, setWebviewStatus] = useState<string>('准备加载在线文档');
  const [lastOnlineDocumentAuthEvent, setLastOnlineDocumentAuthEvent] = useState<OnlineDocumentAuthEvent | null>(null);
  const [isClearingSession, setIsClearingSession] = useState<boolean>(false);
  const [isClearConfirmationOpen, setIsClearConfirmationOpen] = useState<boolean>(false);
  const onlineDocumentShellRef = useRef<HTMLDivElement | null>(null);
  const onlineDocumentHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOnlineDocumentUrl(props.preview.url ?? '');
    setWebviewStatus('准备加载在线文档');
    setLastOnlineDocumentAuthEvent(null);
  }, [props.preview.url]);

  useEffect(() => {
    return projectDocs.onOnlineDocumentWindowOpen((url) => {
      if (!url) {
        return;
      }

      setOnlineDocumentUrl(url);
      setWebviewStatus(`在当前面板打开跳转：${toDisplayUrl(url)}`);
    });
  }, []);

  useEffect(() => {
    return projectDocs.onOnlineDocumentReload(() => {
      const targetUrl = props.preview.url ?? onlineDocumentUrl;
      if (!targetUrl) {
        setWebviewStatus('企业微信认证状态已更新，请重新选择在线文档');
        return;
      }

      setOnlineDocumentUrl(targetUrl);
      setWebviewStatus(`企业微信认证状态已更新，正在回到在线文档：${toDisplayUrl(targetUrl)}`);
      void syncOnlineDocumentViewBounds(targetUrl, true);
    });
  }, [onlineDocumentUrl, props.preview.url]);

  useEffect(() => {
    return projectDocs.onOnlineDocumentAuthEvent((event) => {
      setLastOnlineDocumentAuthEvent(event);
      setWebviewStatus(formatOnlineDocumentAuthEvent(event));
    });
  }, []);

  useEffect(() => {
    if (!onlineDocumentUrl) {
      return;
    }

    void syncOnlineDocumentViewBounds(onlineDocumentUrl, true);
    return () => {
      void projectDocs.setOnlineDocumentViewVisible(false);
    };
  }, [onlineDocumentUrl]);

  useEffect(() => {
    const shell = onlineDocumentShellRef.current;
    const host = onlineDocumentHostRef.current;
    if (!shell || !host || typeof ResizeObserver === 'undefined') {
      return;
    }

    let syncTimer: number | undefined;
    const scheduleBoundsSync = (): void => {
      if (syncTimer !== undefined) {
        window.clearTimeout(syncTimer);
      }
      syncTimer = window.setTimeout(() => {
        void syncOnlineDocumentViewBounds(onlineDocumentUrl, false);
      }, 80);
    };

    const observer = new ResizeObserver(scheduleBoundsSync);
    observer.observe(shell);
    observer.observe(host);
    window.addEventListener('resize', scheduleBoundsSync);
    scheduleBoundsSync();

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', scheduleBoundsSync);
      if (syncTimer !== undefined) {
        window.clearTimeout(syncTimer);
      }
    };
  }, [onlineDocumentUrl]);

  async function syncOnlineDocumentViewBounds(url: string, shouldShow: boolean): Promise<void> {
    const host = onlineDocumentHostRef.current;
    if (!host || !url) {
      return;
    }

    const bounds = toOnlineDocumentViewBounds(host.getBoundingClientRect());
    if (shouldShow) {
      await projectDocs.showOnlineDocumentView(url, bounds);
      setWebviewStatus(`在线文档加载中：${toDisplayUrl(url)}`);
      return;
    }

    await projectDocs.setOnlineDocumentViewBounds(bounds);
  }

  async function reloadOriginalDocument(): Promise<void> {
    const targetUrl = props.preview.url;
    if (!targetUrl) {
      return;
    }

    setOnlineDocumentUrl(targetUrl);
    setWebviewStatus(`正在重新加载：${toDisplayUrl(targetUrl)}`);
    await syncOnlineDocumentViewBounds(targetUrl, true);
  }

  async function openClearLoginConfirmation(): Promise<void> {
    setIsClearConfirmationOpen(true);
    await projectDocs.setOnlineDocumentViewVisible(false);
  }

  async function closeClearLoginConfirmation(): Promise<void> {
    setIsClearConfirmationOpen(false);
    if (onlineDocumentUrl) {
      await syncOnlineDocumentViewBounds(onlineDocumentUrl, true);
    }
  }

  async function clearLoginSession(): Promise<void> {
    const targetUrl = props.preview.url;
    if (!targetUrl) {
      return;
    }

    setIsClearConfirmationOpen(false);
    setIsClearingSession(true);
    try {
      await projectDocs.clearOnlineDocumentSession(targetUrl);
      setLastOnlineDocumentAuthEvent(null);
      setWebviewStatus('登录状态已清除，重新加载后需要再次登录');
      await reloadOriginalDocument();
    } catch (error) {
      setWebviewStatus(error instanceof Error ? error.message : '清除登录状态失败');
      if (onlineDocumentUrl) {
        await syncOnlineDocumentViewBounds(onlineDocumentUrl, true);
      }
    } finally {
      setIsClearingSession(false);
    }
  }

  return (
    <div ref={onlineDocumentShellRef} className="online-document-shell">
      <div className="online-document-status">
        <span>{webviewStatus}</span>
        <small title={onlineDocumentUrl}>{onlineDocumentUrl}</small>
        {lastOnlineDocumentAuthEvent && (
          <small title={lastOnlineDocumentAuthEvent.url ?? ''}>
            {formatOnlineDocumentAuthEvent(lastOnlineDocumentAuthEvent)}
          </small>
        )}
        <div className="online-document-status-actions">
          <button type="button" onClick={() => void reloadOriginalDocument()}>
            重新加载
          </button>
          <button
            type="button"
            disabled={isClearingSession}
            onClick={() => void openClearLoginConfirmation()}
          >
            {isClearingSession ? '正在清除' : '退出登录'}
          </button>
        </div>
      </div>
      <div ref={onlineDocumentHostRef} className="online-document-native-host" aria-label={props.preview.title} />
      {isClearConfirmationOpen && (
        <div className="online-document-confirmation-backdrop">
          <div className="online-document-confirmation" role="dialog" aria-modal="true" aria-labelledby="clear-login-title">
            <strong id="clear-login-title">退出在线文档账号</strong>
            <p>将清除当前平台保存在本机的登录状态。重新查看该平台文档时，需要再次登录。</p>
            <div>
              <button type="button" onClick={() => void closeClearLoginConfirmation()}>
                取消
              </button>
              <button type="button" className="danger" onClick={() => void clearLoginSession()}>
                确认退出
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function toOnlineDocumentViewBounds(rect: DOMRect): OnlineDocumentViewBounds {
  return {
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height
  };
}

function toDisplayUrl(value: string): string {
  if (!value) {
    return '-';
  }

  try {
    const url = new URL(value);
    return `${url.hostname}${url.pathname}`;
  } catch {
    return value;
  }
}

function formatOnlineDocumentAuthEvent(event: OnlineDocumentAuthEvent): string {
  const target = event.url ? `：${toDisplayUrl(event.url)}` : '';
  switch (event.type) {
    case 'auth-window-created':
      return `企业微信认证窗口已打开${target}`;
    case 'auth-window-navigated':
      return `企业微信认证窗口已跳转${target}`;
    case 'auth-window-loaded':
      return `企业微信认证页面已加载${target}`;
    case 'auth-verification-started':
      return `正在验证原始在线文档${event.url ? `：${toDisplayUrl(event.url)}` : ''}`;
    case 'auth-session-persisted':
      return `企业微信登录状态已保存${target}`;
    case 'auth-failed':
      return event.reason ?? '在线文档认证失败';
    case 'auth-session-cleared':
      return '在线文档登录状态已清除';
    case 'auth-window-closed':
      return `企业微信认证窗口已关闭${target}`;
  }
}

function MarkdownPreview(props: { preview: DocumentPreview }): JSX.Element {
  const [markdownPreviewMode, setMarkdownPreviewMode] = useState<MarkdownPreviewMode>('reading');
  const content = props.preview.content ?? '';

  return (
    <div className="markdown-preview">
      <div className="markdown-preview-toolbar" aria-label="Markdown 预览模式">
        <button
          className={markdownPreviewMode === 'reading' ? 'active' : ''}
          type="button"
          aria-pressed={markdownPreviewMode === 'reading'}
          onClick={() => setMarkdownPreviewMode('reading')}
        >
          阅读
        </button>
        <button
          className={markdownPreviewMode === 'source' ? 'active' : ''}
          type="button"
          aria-pressed={markdownPreviewMode === 'source'}
          onClick={() => setMarkdownPreviewMode('source')}
        >
          源码
        </button>
      </div>
      {markdownPreviewMode === 'reading' ? (
        <article className="markdown-body">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{ a: NonNavigatingMarkdownLink }}
          >
            {content}
          </ReactMarkdown>
        </article>
      ) : (
        <pre className="text-preview markdown-source">{content}</pre>
      )}
    </div>
  );
}

function ImagePreview(props: { preview: DocumentPreview }): JSX.Element {
  const imagePreviewCanvasRef = useRef<HTMLDivElement | null>(null);
  const pendingImageWheelDeltaRef = useRef<number>(0);
  const imageWheelFrameRef = useRef<number | null>(null);
  const [imageZoomScale, setImageZoomScale] = useState<number>(1);
  const [isImageFitToView, setIsImageFitToView] = useState<boolean>(true);
  const [imageNaturalSize, setImageNaturalSize] = useState<ImageNaturalSize | null>(null);

  useEffect(() => {
    function handleImageWheel(event: WheelEvent): void {
      const canvas = imagePreviewCanvasRef.current;
      if (!event.ctrlKey || !canvas || !(event.target instanceof Node) || !canvas.contains(event.target)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      pendingImageWheelDeltaRef.current += event.deltaY < 0 ? 0.1 : -0.1;
      if (imageWheelFrameRef.current !== null) {
        return;
      }

      imageWheelFrameRef.current = window.requestAnimationFrame(() => {
        const wheelDelta = pendingImageWheelDeltaRef.current;
        pendingImageWheelDeltaRef.current = 0;
        imageWheelFrameRef.current = null;
        if (wheelDelta === 0) {
          return;
        }

        setIsImageFitToView(false);
        setImageZoomScale((current) => clampImageZoom(current + wheelDelta));
      });
    }

    window.addEventListener('wheel', handleImageWheel, { capture: true, passive: false });
    return () => {
      window.removeEventListener('wheel', handleImageWheel, { capture: true });
      if (imageWheelFrameRef.current !== null) {
        window.cancelAnimationFrame(imageWheelFrameRef.current);
        imageWheelFrameRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    pendingImageWheelDeltaRef.current = 0;
    if (imageWheelFrameRef.current !== null) {
      window.cancelAnimationFrame(imageWheelFrameRef.current);
      imageWheelFrameRef.current = null;
    }
    setImageZoomScale(1);
    setIsImageFitToView(true);
    setImageNaturalSize(null);
  }, [props.preview.documentId, props.preview.dataUrl]);

  const zoomPercent = `${Math.round(imageZoomScale * 100)}%`;
  const isOriginalImageSize = !isImageFitToView && imageZoomScale === 1;
  const imagePreviewFrameStyle: React.CSSProperties | undefined =
    !isImageFitToView && imageNaturalSize
      ? {
          width: scaledImageDimension(imageNaturalSize.width, imageZoomScale),
          height: scaledImageDimension(imageNaturalSize.height, imageZoomScale)
        }
      : undefined;
  const imageStyle: React.CSSProperties | undefined =
    !isImageFitToView
      ? {
          transform: `scale(${imageZoomScale})`,
          transformOrigin: 'top left'
        }
      : undefined;

  function changeZoom(delta: number): void {
    setIsImageFitToView(false);
    setImageZoomScale((current) => clampImageZoom(current + delta));
  }

  function useOriginalSize(): void {
    setIsImageFitToView(false);
    setImageZoomScale(1);
  }

  function fitImageToView(): void {
    setIsImageFitToView(true);
    setImageZoomScale(1);
  }

  return (
    <div className="image-preview-shell">
      <div className="image-preview-toolbar" aria-label="图片预览工具">
        <button
          type="button"
          title="缩小"
          aria-label="缩小"
          disabled={!isImageFitToView && imageZoomScale <= 0.25}
          onClick={() => changeZoom(-0.25)}
        >
          <ZoomOut size={15} />
        </button>
        <span role="status" aria-live="polite" aria-atomic="true">
          {isImageFitToView ? '适配窗口' : zoomPercent}
        </span>
        <button
          type="button"
          title="放大"
          aria-label="放大"
          disabled={!isImageFitToView && imageZoomScale >= 4}
          onClick={() => changeZoom(0.25)}
        >
          <ZoomIn size={15} />
        </button>
        <button
          className={isImageFitToView ? 'active' : ''}
          type="button"
          title="适配窗口"
          aria-label="适配窗口"
          aria-pressed={isImageFitToView}
          onClick={fitImageToView}
        >
          <Maximize2 size={15} />
          适配
        </button>
        <button
          className={isOriginalImageSize ? 'active' : ''}
          type="button"
          title="原始大小"
          aria-label="原始大小"
          aria-pressed={isOriginalImageSize}
          onClick={useOriginalSize}
        >
          <RotateCcw size={15} />
          原始大小
        </button>
      </div>
      <div
        ref={imagePreviewCanvasRef}
        className={isImageFitToView ? 'image-preview-canvas fit' : 'image-preview-canvas'}
      >
        <div className="image-preview-frame" style={imagePreviewFrameStyle}>
          <img
            className={isImageFitToView ? 'image-preview fit' : 'image-preview manual'}
            src={props.preview.dataUrl}
            alt={props.preview.title}
            style={imageStyle}
            onLoad={(event) => {
              setImageNaturalSize({
                width: event.currentTarget.naturalWidth,
                height: event.currentTarget.naturalHeight
              });
            }}
          />
        </div>
      </div>
    </div>
  );
}

function renderDocumentPreview(preview: DocumentPreview | null, isPreviewLoading: boolean): JSX.Element {
  if (isPreviewLoading) {
    return <div className="preview-placeholder">正在加载预览...</div>;
  }

  if (!preview) {
    return <div className="preview-placeholder">无法生成预览</div>;
  }

  switch (preview.kind) {
    case 'online':
      return <iframe className="content-frame" title={preview.title} src={preview.url} />;
    case 'online-native':
      if (projectDocsClient.runtimeMode !== 'electron') {
        return (
          <div className="preview-placeholder">
            <FileText size={34} />
            <div>该在线文档需要在 Electron 客户端中内置打开</div>
            <small>{preview.url}</small>
          </div>
        );
      }

      return <OnlineDocumentNativeView preview={preview} />;
    case 'online-external':
      return (
        <div className="preview-placeholder">
          <FileText size={34} />
          <div>{preview.reason ?? '该在线文档需要在外部浏览器中打开'}</div>
          <small>{preview.url}</small>
          <small>请使用右侧“打开”按钮继续访问。</small>
        </div>
      );
    case 'markdown':
      return <MarkdownPreview preview={preview} />;
    case 'text':
      return <pre className="text-preview">{preview.content}</pre>;
    case 'image':
      return <ImagePreview preview={preview} />;
    case 'pdf':
      return <iframe className="content-frame" title={preview.title} src={preview.dataUrl} />;
    case 'unsupported':
      return (
        <div className="preview-placeholder">
          <FileText size={34} />
          <div>{preview.reason ?? '当前文件无法内置预览'}</div>
          <small>{preview.externalPath}</small>
        </div>
      );
  }
}

function DocumentMeta(props: { document: DocumentItem }): JSX.Element {
  return (
    <div className="document-meta">
      <div className="meta-row">
        <span>类型</span>
        <strong>{documentStorageDisplayLabel(props.document)}</strong>
      </div>
      <div className="meta-row">
        <span>路径</span>
        <strong>{props.document.url ?? props.document.projectRelativePath}</strong>
      </div>
      {props.document.originalPath && (
        <div className="meta-row">
          <span>原始</span>
          <strong>{props.document.originalPath}</strong>
        </div>
      )}
      <div className="meta-row">
        <span>标签</span>
        <strong>{props.document.tags.length === 0 ? '-' : props.document.tags.join('、')}</strong>
      </div>
      <div className="meta-row">
        <span>备注</span>
        <strong>{props.document.note || '-'}</strong>
      </div>
      <div className="meta-row">
        <span>打开</span>
        <strong>{formatDateTime(props.document.lastOpenedAt)}</strong>
      </div>
    </div>
  );
}

function ContextMenu(props: {
  state: ContextMenuState;
  agentContextSelections: AgentContextSelection[];
  onAddAgentContext: (selection: AgentContextSelection) => void;
  onResetAgentContext: () => void;
  onCreateRootDirectory: () => Promise<void>;
  onCreateDirectory: (directoryId: string) => Promise<void>;
  onAddLocalDirectory: (directoryId: string) => Promise<void>;
  onAddRemoteDirectory: (directoryId: string) => Promise<void>;
  onAddLocalDocument: (directoryId: string) => Promise<void>;
  onAddOnlineDocument: (directoryId: string) => Promise<void>;
  onOpenDirectoryInExplorer: (directoryId: string) => Promise<void>;
  onRenameDirectory: (directoryId: string) => Promise<void>;
  onDeleteDirectory: (directoryId: string) => Promise<void>;
  onOpenDocument: (documentId: string) => Promise<void>;
  onOpenDocumentInExplorer: (documentId: string) => Promise<void>;
  onRenameDocument: (documentId: string) => Promise<void>;
  onDeleteDocument: (documentId: string) => Promise<void>;
  onCloseMenu: () => void;
}): JSX.Element {
  const style = { left: props.state.x, top: props.state.y };
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    focusFirstMenuItem(menuRef.current);
  }, [props.state]);

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (focusMenuItem(event)) {
      return;
    }

    if (event.key !== 'Escape') {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    props.onCloseMenu();
  }

  function handleContextSubmenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.querySelector<HTMLButtonElement>('.context-submenu button:not(:disabled)')?.focus();
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.focus();
    }
  }

  function runMenuAction(action: () => Promise<void>): void {
    props.onCloseMenu();
    void action();
  }

  if (props.state.type === 'directory-root') {
    return (
      <div
        className="context-menu"
        ref={menuRef}
        role="menu"
        aria-label="目录操作菜单"
        style={style}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleMenuKeyDown}
      >
        <button type="button" role="menuitem" onClick={() => runMenuAction(props.onCreateRootDirectory)}>
          <FolderPlus size={14} />
          新建根目录
        </button>
        <button type="button" role="menuitem" onClick={() => {
          props.onCloseMenu();
          props.onResetAgentContext();
        }}>
          <Bot size={14} />
          使用整个项目作为上下文
        </button>
      </div>
    );
  }

  if (props.state.type === 'directory') {
    const directoryId = props.state.id;
    const isInAgentContext = props.agentContextSelections.some(
      (selection) => selection.kind === 'directory' && selection.id === directoryId
    );
    const submenuPlacement = getContextSubmenuPlacement(props.state.x);
    return (
      <div
        className={`context-menu submenu-${submenuPlacement}`}
        ref={menuRef}
        role="menu"
        aria-label="目录操作菜单"
        style={style}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleMenuKeyDown}
      >
        <button
          type="button"
          role="menuitem"
          disabled={isInAgentContext}
          onClick={() => {
            props.onCloseMenu();
            props.onAddAgentContext({ kind: 'directory', id: directoryId });
          }}
        >
          <Bot size={14} />
          {isInAgentContext ? '已添加到上下文' : '添加到上下文'}
        </button>
        <div
          className="context-menu-row has-submenu"
          role="menuitem"
          aria-haspopup="menu"
          tabIndex={0}
          onKeyDown={handleContextSubmenuKeyDown}
        >
          <span>
            <FolderPlus size={14} />
            添加子目录
          </span>
          <ChevronRight size={14} />
          <div className="context-submenu" role="menu" aria-label="添加子目录">
            <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onCreateDirectory(directoryId))}>
              <FolderPlus size={14} />
              新建空目录
            </button>
            <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onAddLocalDirectory(directoryId))}>
              <FolderPlus size={14} />
              添加本地目录
            </button>
            <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onAddRemoteDirectory(directoryId))}>
              <FolderPlus size={14} />
              添加远程目录
            </button>
          </div>
        </div>
        <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onAddLocalDocument(directoryId))}>
          <FilePlus2 size={14} />
          添加本地文档
        </button>
        <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onAddOnlineDocument(directoryId))}>
          <FilePlus2 size={14} />
          添加在线文档
        </button>
        <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onOpenDirectoryInExplorer(directoryId))}>
          在文件管理器中打开
        </button>
        <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onRenameDirectory(directoryId))}>
          重命名
        </button>
        <button
          type="button"
          role="menuitem"
          className="danger"
          onClick={() => runMenuAction(() => props.onDeleteDirectory(directoryId))}
        >
          删除
        </button>
      </div>
    );
  }

  const documentId = props.state.id;
  const isInAgentContext = props.agentContextSelections.some(
    (selection) => selection.kind === 'document' && selection.id === documentId
  );
  return (
    <div
      className="context-menu"
      ref={menuRef}
      role="menu"
      aria-label="文档操作菜单"
      style={style}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={handleMenuKeyDown}
    >
      <button
        type="button"
        role="menuitem"
        disabled={isInAgentContext}
        onClick={() => {
          props.onCloseMenu();
          props.onAddAgentContext({ kind: 'document', id: documentId });
        }}
      >
        <Bot size={14} />
        {isInAgentContext ? '已添加到上下文' : '添加到上下文'}
      </button>
      <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onOpenDocument(documentId))}>
        打开
      </button>
      <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onOpenDocumentInExplorer(documentId))}>
        在文件管理器中打开
      </button>
      <button type="button" role="menuitem" onClick={() => runMenuAction(() => props.onRenameDocument(documentId))}>
        重命名
      </button>
      <button
        type="button"
        role="menuitem"
        className="danger"
        onClick={() => runMenuAction(() => props.onDeleteDocument(documentId))}
      >
        删除
      </button>
    </div>
  );
}

function ActionDialog(props: {
  state: ActionDialogState;
  projectDetails: ProjectDetails | null;
  errorMessage: string | null;
  isSubmitting: boolean;
  onChange: (update: Record<string, string>) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onCancel: () => void;
}): JSX.Element {
  const title = actionDialogTitle(props.state, props.projectDetails);
  const description = actionDialogDescription(props.state, props.projectDetails);
  const actionDialogDescriptionId = description ? 'action-dialog-description' : undefined;
  const actionDialogErrorId = props.errorMessage ? 'action-dialog-error' : undefined;
  const actionDialogDescribedByIds = [actionDialogDescriptionId, actionDialogErrorId]
    .filter(Boolean)
    .join(' ') || undefined;
  const submitLabel = actionDialogSubmitLabel(props.state);
  const isDanger = props.state.type === 'delete-directory' || props.state.type === 'delete-document';

  return (
    <ModalDialogShell
      className="action-dialog"
      titleId="action-dialog-title"
      describedByIds={actionDialogDescribedByIds}
      isSubmitting={props.isSubmitting}
      onSubmit={props.onSubmit}
      onCancel={props.onCancel}
    >
        <div className="dialog-title" id="action-dialog-title">{title}</div>
        {description && <div className="dialog-description" id="action-dialog-description">{description}</div>}

        {renderActionDialogFields(props.state, props.onChange, props.isSubmitting)}

        {props.errorMessage && <div className="dialog-error" id="action-dialog-error" role="alert">{props.errorMessage}</div>}

        <div className="dialog-actions">
          <button className="ghost-button" type="button" disabled={props.isSubmitting} onClick={props.onCancel}>
            取消
          </button>
          <button className={isDanger ? 'danger-button' : 'primary-button'} type="submit" disabled={props.isSubmitting}>
            {submitLabel}
          </button>
        </div>
    </ModalDialogShell>
  );
}

function renderActionDialogFields(
  state: ActionDialogState,
  onChange: (update: Record<string, string>) => void,
  isSubmitting: boolean
): JSX.Element | null {
  switch (state.type) {
    case 'create-directory':
    case 'rename-directory':
      return (
        <label className="dialog-field">
          <span>目录名称</span>
          <input
            autoFocus
            disabled={isSubmitting}
            value={state.name}
            onChange={(event) => onChange({ name: event.target.value })}
            placeholder="输入目录名称"
          />
        </label>
      );
    case 'add-local-document':
      return (
        <>
          <label className="dialog-field">
            <span>文档标题</span>
            <input
              autoFocus
              disabled={isSubmitting}
              value={state.title}
              onChange={(event) => onChange({ title: event.target.value })}
              placeholder="可留空使用原文件名"
            />
          </label>
        </>
      );
    case 'add-remote-directory':
      return (
        <>
          <label className="dialog-field">
            <span>显示名称</span>
            <input
              autoFocus
              disabled={isSubmitting}
              value={state.name}
              onChange={(event) => onChange({ name: event.target.value })}
              placeholder="可留空使用远程目录名"
            />
          </label>
          <label className="dialog-field">
            <span>远程目录路径</span>
            <input
              disabled={isSubmitting}
              value={state.remotePath}
              onChange={(event) => onChange({ remotePath: event.target.value })}
              placeholder="\\\\192.168.1.10\\share"
            />
          </label>
        </>
      );
    case 'add-online-document':
      return (
        <>
          <label className="dialog-field">
            <span>在线文档标题</span>
            <input
              autoFocus
              disabled={isSubmitting}
              value={state.title}
              onChange={(event) => onChange({ title: event.target.value })}
              placeholder="输入标题"
            />
          </label>
          <label className="dialog-field">
            <span>在线文档地址</span>
            <input
              disabled={isSubmitting}
              value={state.url}
              onChange={(event) => onChange({ url: event.target.value })}
              placeholder="https://example.com/spec"
            />
          </label>
        </>
      );
    case 'confirm-drop-import':
      return null;
    case 'rename-document':
      return (
        <label className="dialog-field">
          <span>文档标题</span>
          <input
            autoFocus
            disabled={isSubmitting}
            value={state.title}
            onChange={(event) => onChange({ title: event.target.value })}
            placeholder="输入文档标题"
          />
        </label>
      );
    case 'delete-directory':
    case 'delete-document':
      return null;
  }
}

function actionDialogTitle(state: ActionDialogState, projectDetails: ProjectDetails | null): string {
  switch (state.type) {
    case 'create-directory':
      return state.directoryId ? '新建子目录' : '新建根目录';
    case 'rename-directory':
      return '重命名目录';
    case 'delete-directory':
      return '删除目录';
    case 'add-local-document':
      return '添加本地文档';
    case 'add-remote-directory':
      return '添加远程目录';
    case 'add-online-document':
      return '添加在线文档';
    case 'confirm-drop-import':
      return '确认拖入';
    case 'rename-document':
      return '重命名文档';
    case 'delete-document':
      return `删除“${findDocumentTitle(projectDetails, state.documentId)}”`;
  }
}

function actionDialogDescription(state: ActionDialogState, projectDetails: ProjectDetails | null): string | null {
  switch (state.type) {
    case 'delete-directory': {
      const directoryName = findDirectoryName(projectDetails, state.directoryId);
      if (state.deleteSummary.isEmpty) {
        return `确认删除空目录“${directoryName}”吗？`;
      }
      return `目录“${directoryName}”不是空目录。确认后会删除当前目录及下属 ${state.deleteSummary.childDirectoryCount} 个文件夹、${state.deleteSummary.documentCount} 个文件。`;
    }
    case 'delete-document':
      return '只删除项目工作空间中的副本或快捷方式，外部原始文件不会被删除。';
    case 'add-local-document':
      return '提交后会打开文件选择器，选中文件会复制到当前项目目录。';
    case 'add-remote-directory':
      return '远程目录只保存局域网共享路径快捷方式，不复制远程文件。';
    case 'confirm-drop-import':
      return `将“${dropImportItemLabel(state.item)}”添加到“${findDirectoryName(projectDetails, state.directoryId)}”？`;
    default:
      return null;
  }
}

function actionDialogSubmitLabel(state: ActionDialogState): string {
  switch (state.type) {
    case 'delete-directory':
      return state.deleteSummary.isEmpty ? '确认删除' : '确认递归删除';
    case 'delete-document':
      return '确认删除';
    case 'add-local-document':
      return '选择文件';
    case 'add-remote-directory':
      return '添加';
    case 'confirm-drop-import':
      return '确认添加';
    default:
      return '确认';
  }
}

function findDirectoryName(projectDetails: ProjectDetails | null, directoryId: string): string {
  return projectDetails?.treeNodes.find((node) => node.id === directoryId)?.name ?? '未知目录';
}

function findDocumentTitle(projectDetails: ProjectDetails | null, documentId: string): string {
  return projectDetails?.documents.find((document) => document.id === documentId)?.title ?? '未知文档';
}

function contentTitle(searchQuery: string, selectedDocument: DocumentItem | null, selectedDirectory: TreeNode | null): string {
  if (searchQuery.trim()) {
    return '搜索结果';
  }
  if (selectedDocument) {
    return documentDisplayName(selectedDocument);
  }
  return selectedDirectory?.name ?? '内容预览';
}

function contentSubtitle(searchQuery: string, selectedDocument: DocumentItem | null, selectedDirectory: TreeNode | null): string {
  if (searchQuery.trim()) {
    return `按“${searchQuery.trim()}”筛选项目文档`;
  }
  if (selectedDocument) {
    return selectedDocument.url ?? selectedDocument.projectRelativePath;
  }
  return selectedDirectory?.remotePath ?? selectedDirectory?.relativePath ?? '选择左侧目录或文档查看内容';
}

function matchesDocument(document: DocumentItem, normalizedQueries: string[]): boolean {
  const fields = [
    document.title,
    document.projectRelativePath,
    document.originalPath ?? '',
    document.url ?? '',
    document.note,
    ...document.tags
  ].map((field) => field.toLocaleLowerCase());
  return normalizedQueries.every((normalizedQuery) => fields.some((field) => field.includes(normalizedQuery)));
}

function normalizeSearchQueries(searchQuery: string): string[] {
  return searchQuery
    .trim()
    .toLocaleLowerCase()
    .split(/[\s,，;；|\\/]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

function compareDocuments(left: DocumentItem, right: DocumentItem): number {
  if (left.favorite !== right.favorite) {
    return left.favorite ? -1 : 1;
  }
  return left.title.localeCompare(right.title, 'zh-CN');
}

function canAcceptDropOnDirectory(node: TreeNode): boolean {
  return node.directoryKind !== 'remote';
}

function canMoveDocumentToDirectory(document: DocumentItem, node: TreeNode): boolean {
  return document.storageType !== 'RemoteFile' && node.directoryKind !== 'remote' && document.directoryId !== node.id;
}

function hasSupportedDropData(dataTransfer: DataTransfer): boolean {
  const types = Array.from(dataTransfer.types);
  return (
    dataTransfer.files.length > 0 ||
    types.includes(INTERNAL_DOCUMENT_DRAG_TYPE) ||
    types.includes('Files') ||
    types.includes('text/uri-list') ||
    types.includes('text/plain')
  );
}

function extractDroppedUrl(dataTransfer: DataTransfer): string | null {
  const uriList = dataTransfer
    .getData('text/uri-list')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith('#'));
  if (uriList && isHttpUrl(uriList)) {
    return uriList;
  }

  const plainText = dataTransfer.getData('text/plain').trim();
  return isHttpUrl(plainText) ? plainText : null;
}

function extractDroppedPath(dataTransfer: DataTransfer): string | null {
  const plainText = trimDroppedText(dataTransfer.getData('text/plain'));
  if (!plainText || isHttpUrl(plainText)) {
    return null;
  }

  const fileUrlPath = pathFromFileUrl(plainText);
  if (fileUrlPath) {
    return fileUrlPath;
  }

  return isLikelyFileSystemPath(plainText) ? plainText : null;
}

function trimDroppedText(value: string): string {
  return value.trim().replace(/^["']|["']$/g, '');
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function pathFromFileUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'file:') {
      return null;
    }
    const decodedPath = decodeURIComponent(url.pathname);
    return decodedPath.replace(/^\/([A-Za-z]:)/, '$1').replaceAll('/', '\\');
  } catch {
    return null;
  }
}

function isLikelyFileSystemPath(value: string): boolean {
  return value.startsWith('\\\\') || /^[A-Za-z]:[\\/]/.test(value);
}

function basenameFromDroppedPath(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

function stripFileExtension(fileName: string): string {
  const lastDotIndex = fileName.lastIndexOf('.');
  if (lastDotIndex <= 0) {
    return fileName;
  }
  return fileName.slice(0, lastDotIndex);
}

function dropImportItemLabel(item: DropImportItem): string {
  switch (item.kind) {
    case 'local-file':
    case 'local-directory':
    case 'remote-directory':
      return item.title || basenameFromDroppedPath(item.sourcePath);
    case 'online-document':
      return item.title || item.url;
  }
}

function resolveProjectListReturnProjectId(projects: ProjectInfo[], candidateProjectId: string | null): string | null {
  if (!candidateProjectId) {
    return projects.length === 1 ? projects[0].id : null;
  }

  return projects.some((project) => project.id === candidateProjectId) ? candidateProjectId : null;
}

function defaultExpandedDirectoryIds(details: ProjectDetails): Set<string> {
  return new Set<string>(details.treeNodes.filter((node) => node.parentId === null).map((node) => node.id));
}

function keepExistingExpandedDirectories(current: Set<string>, details: ProjectDetails): Set<string> {
  const existingDirectoryIds = new Set<string>(details.treeNodes.map((node) => node.id));
  const next = new Set<string>();

  for (const directoryId of current) {
    if (existingDirectoryIds.has(directoryId)) {
      next.add(directoryId);
    }
  }

  if (next.size === 0) {
    return defaultExpandedDirectoryIds(details);
  }

  return next;
}

function getDirectoryDeleteSummary(projectDetails: ProjectDetails, directoryId: string): DirectoryDeleteSummary {
  const descendantDirectoryIds = collectDescendantDirectoryIds(projectDetails.treeNodes, directoryId);
  const affectedDirectoryIds = new Set<string>([directoryId, ...descendantDirectoryIds]);
  const documentCount = projectDetails.documents.filter((document) => affectedDirectoryIds.has(document.directoryId)).length;
  return {
    childDirectoryCount: descendantDirectoryIds.length,
    documentCount,
    isEmpty: descendantDirectoryIds.length === 0 && documentCount === 0
  };
}

function collectDescendantDirectoryIds(nodes: TreeNode[], directoryId: string): string[] {
  const children = nodes.filter((node) => node.parentId === directoryId);
  return children.flatMap((child) => [child.id, ...collectDescendantDirectoryIds(nodes, child.id)]);
}

function clampContextMenuPosition(clientX: number, clientY: number): ContextMenuPosition {
  return clampContextMenuPositionWithHeight(clientX, clientY, 258);
}

function clampDirectoryContextMenuPosition(clientX: number, clientY: number): ContextMenuPosition {
  const position = clampContextMenuPosition(clientX, clientY);
  const menuHeight = 258;
  const inlineDirectoryMenuHeight = 357;
  if (getContextSubmenuPlacement(position.x) === 'inline') {
    return clampContextMenuPositionWithHeight(clientX, clientY, inlineDirectoryMenuHeight);
  }
  return clampContextMenuPositionWithHeight(clientX, clientY, menuHeight);
}

function clampContextMenuPositionWithHeight(clientX: number, clientY: number, menuHeight: number): ContextMenuPosition {
  const menuWidth = 190;
  const viewportPadding = 8;
  return {
    x: Math.max(viewportPadding, Math.min(clientX, window.innerWidth - menuWidth - viewportPadding)),
    y: Math.max(viewportPadding, Math.min(clientY, window.innerHeight - menuHeight - viewportPadding))
  };
}

function getContextSubmenuPlacement(menuX: number): ContextSubmenuPlacement {
  const menuWidth = 190;
  const submenuWidth = 176;
  const submenuGap = 6;
  const viewportPadding = 8;
  if (menuX + menuWidth * 2 + submenuGap + viewportPadding > window.innerWidth) {
    if (menuX - submenuWidth - submenuGap < viewportPadding) {
      return 'inline';
    }
    return 'left';
  }
  return 'right';
}

function clampDocumentTabBatchMenuPosition(clientX: number, clientY: number): DocumentTabBatchMenuPosition {
  const menuWidth = 132;
  const menuHeight = 132;
  const viewportPadding = 8;
  return {
    x: Math.max(viewportPadding, Math.min(clientX, window.innerWidth - menuWidth - viewportPadding)),
    y: Math.max(viewportPadding, Math.min(clientY, window.innerHeight - menuHeight - viewportPadding))
  };
}

function clampImageZoom(value: number): number {
  return Math.max(0.25, Math.min(4, value));
}

function scaledImageDimension(size: number, scale: number): string {
  return `${Math.max(1, Math.round(size * scale))}px`;
}

function formatDateTime(value: string | null): string {
  if (!value) {
    return '-';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sameAgentContextSelections(
  left: AgentContextSelection[],
  right: AgentContextSelection[]
): boolean {
  if (left.length !== right.length) return false;
  const normalize = (selections: AgentContextSelection[]): string[] => selections
    .map((selection) => `${selection.kind}:${selection.id}`)
    .sort((first, second) => first.localeCompare(second));
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  return normalizedLeft.every((value, index) => value === normalizedRight[index]);
}

const rootElement = typeof document === 'undefined' ? null : document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

