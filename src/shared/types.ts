export type StageType = 'requirements' | 'development' | 'testing' | 'operations';

export type DocumentStorageType =
  | 'ImportedLocalFile'
  | 'OnlineShortcut'
  | 'MarkdownFile'
  | 'ImageFile'
  | 'RemoteFile';

export type DocumentKind = 'local' | 'online';

export type DocumentPreviewKind =
  | 'online'
  | 'online-native'
  | 'online-external'
  | 'markdown'
  | 'text'
  | 'image'
  | 'pdf'
  | 'unsupported';

export type DirectoryKind = 'local' | 'remote';
export type AppLayoutMode = 'normal' | 'simple';
export type SimpleModeDockAction = 'expand' | 'openProjectList' | 'openSettings';
export type AgentProviderType = 'openai' | 'deepseek' | 'kimi' | 'custom';
export type AgentContextSelectionKind = 'directory' | 'document';
export type AgentSourceReadStatus =
  | 'included'
  | 'metadata-only'
  | 'login-required'
  | 'unsupported'
  | 'timeout'
  | 'failed';

export interface AgentSettings {
  provider: AgentProviderType;
  baseUrl: string;
  model: string;
  apiKeyConfigured: boolean;
}

export interface UpdateAgentSettingsInput {
  provider: AgentProviderType;
  baseUrl: string;
  model: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface AgentContextSelection {
  kind: AgentContextSelectionKind;
  id: string;
}

export interface AgentChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AskAgentInput {
  projectId: string;
  contextSelections: AgentContextSelection[];
  question: string;
  history: AgentChatMessage[];
}

export interface AgentSource {
  documentId: string;
  title: string;
  projectRelativePath: string;
  url?: string;
  sourceType: 'local' | 'remote' | 'online';
  readStatus: AgentSourceReadStatus;
  contentIncluded: boolean;
  reason?: string;
}

export interface AgentAnswer {
  content: string;
  sources: AgentSource[];
  truncated: boolean;
  omittedDocumentCount: number;
  steps?: AgentRunStep[];
}

export type AgentConversationStatus = 'idle' | 'running' | 'failed' | 'cancelled' | 'interrupted';
export type AgentMessageStatus = 'pending' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
export type AgentRunStepKind = 'search' | 'read' | 'answer';
export type AgentRunStepStatus = 'running' | 'completed' | 'failed';

export interface AgentRunStep {
  id: string;
  kind: AgentRunStepKind;
  title: string;
  detail?: string;
  status: AgentRunStepStatus;
  createdAt: string;
  completedAt?: string;
}

export interface AgentConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  status: AgentMessageStatus;
  sources?: AgentSource[];
  truncated?: boolean;
  omittedDocumentCount?: number;
  steps?: AgentRunStep[];
  error?: string;
}

export interface AgentConversationSummary {
  id: string;
  projectId: string;
  title: string;
  contextSelections: AgentContextSelection[];
  status: AgentConversationStatus;
  messageCount: number;
  lastMessagePreview?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentConversation extends AgentConversationSummary {
  messages: AgentConversationMessage[];
  lastError?: string;
}

export interface CreateAgentConversationInput {
  projectId: string;
  contextSelections: AgentContextSelection[];
}

export interface RenameAgentConversationInput {
  projectId: string;
  conversationId: string;
  title: string;
}

export interface DeleteAgentConversationInput {
  projectId: string;
  conversationId: string;
}

export interface SendAgentConversationMessageInput {
  projectId: string;
  conversationId: string;
  question: string;
}

export interface CancelAgentConversationRunInput {
  projectId: string;
  conversationId: string;
}

export interface EditAgentConversationMessageInput {
  projectId: string;
  conversationId: string;
  messageId: string;
  question: string;
}

export interface AgentConversationUpdateEvent {
  conversation: AgentConversation;
}

export interface WorkspaceSettings {
  workspacePath: string | null;
  lastProjectId: string | null;
  layout: AppLayoutSettings;
  hotkey: HotkeySettings;
}

export interface AppLayoutSettings {
  sidebarWidth: number;
  agentPanelWidth: number;
  sidebarOpen: boolean;
  documentDetailsOpen: boolean;
  inspectorOpen: boolean;
  mode: AppLayoutMode;
  edgeSnapEnabled: boolean;
}

export interface HotkeySettings {
  enabled: boolean;
  toggleWindowShortcut: string;
}

export interface ProjectInfo {
  id: string;
  name: string;
  path: string;
  createdAt: string;
  updatedAt: string;
}

export interface TreeNode {
  id: string;
  name: string;
  parentId: string | null;
  stageType: StageType;
  relativePath: string;
  directoryKind?: DirectoryKind;
  remotePath?: string;
  isFixed: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentItem {
  id: string;
  title: string;
  kind: DocumentKind;
  storageType: DocumentStorageType;
  directoryId: string;
  projectRelativePath: string;
  originalPath?: string;
  url?: string;
  tags: string[];
  note: string;
  createdAt: string;
  updatedAt: string;
  lastOpenedAt: string | null;
  favorite: boolean;
}

export interface DocumentPreview {
  documentId: string;
  title: string;
  kind: DocumentPreviewKind;
  mimeType?: string;
  content?: string;
  dataUrl?: string;
  url?: string;
  externalPath?: string;
  reason?: string;
}

export interface OnlineDocumentAuthEvent {
  type:
    | 'auth-window-created'
    | 'auth-window-navigated'
    | 'auth-window-loaded'
    | 'auth-verification-started'
    | 'auth-session-persisted'
    | 'auth-failed'
    | 'auth-session-cleared'
    | 'auth-window-closed';
  url?: string;
  platformId?: 'wecom' | 'wps';
  reason?: string;
  occurredAt: string;
}

export interface OnlineDocumentAuthState {
  status: 'authenticated' | 'login-required' | 'failed' | 'cleared';
  platformId: 'wecom' | 'wps' | null;
  reason?: string;
  occurredAt: string;
}

export interface OnlineDocumentViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SimpleModeDockSnapshotInput {
  projectName: string | null;
  errorMessage: string | null;
}

export interface SimpleModeDockSnapshot extends SimpleModeDockSnapshotInput {
  projectLabel: string;
}

export interface SimpleModeDockMoveDelta {
  deltaY: number;
}

export interface ProjectDetails {
  project: ProjectInfo;
  treeNodes: TreeNode[];
  documents: DocumentItem[];
}

export interface AddLocalDocumentInput {
  projectId: string;
  directoryId: string;
  sourceFilePath: string;
  title?: string;
  tags?: string[];
  note?: string;
}

export interface AddLocalDirectoryInput {
  projectId: string;
  directoryId: string;
  sourceDirectoryPath: string;
}

export interface AddRemoteDirectoryInput {
  projectId: string;
  parentId: string;
  remotePath: string;
  name?: string;
}

export interface AddOnlineDocumentInput {
  projectId: string;
  directoryId: string;
  title: string;
  url: string;
  tags?: string[];
  note?: string;
}

export interface CreateDirectoryInput {
  projectId: string;
  parentId: string | null;
  name: string;
}

export interface RenameDirectoryInput {
  projectId: string;
  directoryId: string;
  name: string;
}

export interface RenameDocumentInput {
  projectId: string;
  documentId: string;
  title: string;
}

export interface MoveDocumentInput {
  projectId: string;
  documentId: string;
  targetDirectoryId: string;
}

export interface DroppedPathInspection {
  path: string;
  kind: 'file' | 'directory';
  isRemote: boolean;
  name: string;
}

export interface ProjectDocsApi {
  getSettings: () => Promise<WorkspaceSettings>;
  chooseWorkspace: () => Promise<WorkspaceSettings>;
  updateLayout: (settings: AppLayoutSettings) => Promise<WorkspaceSettings>;
  updateHotkey: (settings: HotkeySettings) => Promise<WorkspaceSettings>;
  getAgentSettings: () => Promise<AgentSettings>;
  updateAgentSettings: (input: UpdateAgentSettingsInput) => Promise<AgentSettings>;
  askAgent: (input: AskAgentInput) => Promise<AgentAnswer>;
  listAgentConversations: (projectId: string) => Promise<AgentConversationSummary[]>;
  createAgentConversation: (input: CreateAgentConversationInput) => Promise<AgentConversation>;
  getAgentConversation: (projectId: string, conversationId: string) => Promise<AgentConversation>;
  renameAgentConversation: (input: RenameAgentConversationInput) => Promise<AgentConversation>;
  deleteAgentConversation: (input: DeleteAgentConversationInput) => Promise<void>;
  sendAgentConversationMessage: (input: SendAgentConversationMessageInput) => Promise<AgentConversation>;
  editAgentConversationMessage: (input: EditAgentConversationMessageInput) => Promise<AgentConversation>;
  cancelAgentConversationRun: (input: CancelAgentConversationRunInput) => Promise<AgentConversation>;
  onAgentConversationUpdate: (listener: (event: AgentConversationUpdateEvent) => void) => () => void;
  listProjects: (workspacePath: string) => Promise<ProjectInfo[]>;
  createProject: (workspacePath: string, name: string) => Promise<ProjectInfo>;
  openProject: (projectId: string) => Promise<ProjectDetails>;
  shareProject: (projectId: string) => Promise<void>;
  createDirectory: (input: CreateDirectoryInput) => Promise<ProjectDetails>;
  renameDirectory: (input: RenameDirectoryInput) => Promise<ProjectDetails>;
  deleteDirectory: (
    projectId: string,
    directoryId: string,
    allowNonEmpty: boolean
  ) => Promise<ProjectDetails>;
  openDirectoryInExplorer: (projectId: string, directoryId: string) => Promise<void>;
  chooseAndAddLocalDocument: (
    input: Omit<AddLocalDocumentInput, 'sourceFilePath'>
  ) => Promise<ProjectDetails>;
  addLocalDocumentByPath: (input: AddLocalDocumentInput) => Promise<ProjectDetails>;
  chooseAndAddLocalDirectory: (
    input: Omit<AddLocalDirectoryInput, 'sourceDirectoryPath'>
  ) => Promise<ProjectDetails>;
  addLocalDirectoryByPath: (input: AddLocalDirectoryInput) => Promise<ProjectDetails>;
  addRemoteDirectory: (input: AddRemoteDirectoryInput) => Promise<ProjectDetails>;
  addOnlineDocument: (input: AddOnlineDocumentInput) => Promise<ProjectDetails>;
  inspectDroppedPath: (path: string) => Promise<DroppedPathInspection>;
  getPathForFile: (file: File) => string;
  suggestOnlineDocumentTitle: (url: string) => Promise<string>;
  openDocument: (projectId: string, documentId: string) => Promise<ProjectDetails>;
  getDocumentPreview: (projectId: string, documentId: string) => Promise<DocumentPreview>;
  openDocumentInExplorer: (projectId: string, documentId: string) => Promise<void>;
  renameDocument: (input: RenameDocumentInput) => Promise<ProjectDetails>;
  moveDocument: (input: MoveDocumentInput) => Promise<ProjectDetails>;
  deleteDocument: (projectId: string, documentId: string) => Promise<ProjectDetails>;
  toggleFavorite: (projectId: string, documentId: string) => Promise<ProjectDetails>;
  showOnlineDocumentView: (url: string, bounds: OnlineDocumentViewBounds) => Promise<void>;
  setOnlineDocumentViewBounds: (bounds: OnlineDocumentViewBounds) => Promise<void>;
  setOnlineDocumentViewVisible: (visible: boolean) => Promise<void>;
  hideOnlineDocumentView: () => Promise<void>;
  clearOnlineDocumentSession: (url: string) => Promise<OnlineDocumentAuthState>;
  setSimpleModeDocked: (docked: boolean) => Promise<void>;
  updateSimpleModeDockSnapshot: (snapshot: SimpleModeDockSnapshotInput) => Promise<void>;
  getSimpleModeDockSnapshot: () => Promise<SimpleModeDockSnapshot>;
  requestSimpleModeDockAction: (action: SimpleModeDockAction) => Promise<void>;
  moveSimpleModeDockAlongEdge: (delta: SimpleModeDockMoveDelta) => Promise<void>;
  onSimpleModeDockStateChange: (listener: (docked: boolean) => void) => () => void;
  onSimpleModeDockSnapshotChange: (listener: (snapshot: SimpleModeDockSnapshot) => void) => () => void;
  onSimpleModeDockAction: (listener: (action: SimpleModeDockAction) => void) => () => void;
  onOnlineDocumentWindowOpen: (listener: (url: string) => void) => () => void;
  onOnlineDocumentReload: (listener: () => void) => () => void;
  onOnlineDocumentAuthEvent: (listener: (event: OnlineDocumentAuthEvent) => void) => () => void;
}
