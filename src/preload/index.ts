import { contextBridge, ipcRenderer, webFrame, webUtils, type IpcRendererEvent } from 'electron';
import type {
  AddLocalDirectoryInput,
  AddLocalDocumentInput,
  AddOnlineDocumentInput,
  AddRemoteDirectoryInput,
  AskAgentInput,
  AgentConversationUpdateEvent,
  CancelAgentConversationRunInput,
  CreateDirectoryInput,
  CreateAgentConversationInput,
  DeleteAgentConversationInput,
  EditAgentConversationMessageInput,
  OnlineDocumentAuthEvent,
  ProjectDocsApi,
  RenameDirectoryInput,
  RenameDocumentInput,
  RenameAgentConversationInput,
  SendAgentConversationMessageInput,
  MoveDocumentInput,
  SimpleModeDockAction,
  SimpleModeDockMoveDelta,
  SimpleModeDockSnapshot,
  UpdateAgentSettingsInput
} from '../shared/types';

webFrame.setZoomFactor(1);
webFrame.setVisualZoomLevelLimits(1, 1);

const api: ProjectDocsApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  chooseWorkspace: () => ipcRenderer.invoke('settings:chooseWorkspace'),
  updateLayout: (settings) => ipcRenderer.invoke('settings:updateLayout', settings),
  updateHotkey: (settings) => ipcRenderer.invoke('settings:updateHotkey', settings),
  getAgentSettings: () => ipcRenderer.invoke('agent:getSettings'),
  updateAgentSettings: (input: UpdateAgentSettingsInput) => ipcRenderer.invoke('agent:updateSettings', input),
  askAgent: (input: AskAgentInput) => ipcRenderer.invoke('agent:ask', input),
  listAgentConversations: (projectId: string) => ipcRenderer.invoke('agent:conversations:list', projectId),
  createAgentConversation: (input: CreateAgentConversationInput) =>
    ipcRenderer.invoke('agent:conversations:create', input),
  getAgentConversation: (projectId: string, conversationId: string) =>
    ipcRenderer.invoke('agent:conversations:get', projectId, conversationId),
  renameAgentConversation: (input: RenameAgentConversationInput) =>
    ipcRenderer.invoke('agent:conversations:rename', input),
  deleteAgentConversation: (input: DeleteAgentConversationInput) =>
    ipcRenderer.invoke('agent:conversations:delete', input),
  sendAgentConversationMessage: (input: SendAgentConversationMessageInput) =>
    ipcRenderer.invoke('agent:conversations:send', input),
  cancelAgentConversationRun: (input: CancelAgentConversationRunInput) =>
    ipcRenderer.invoke('agent:conversations:cancel', input),
  editAgentConversationMessage: (input: EditAgentConversationMessageInput) =>
    ipcRenderer.invoke('agent:conversations:edit', input),
  onAgentConversationUpdate: (listener) => {
    const handler = (_event: IpcRendererEvent, payload: AgentConversationUpdateEvent): void => listener(payload);
    ipcRenderer.on('agent:conversations:update', handler);
    return () => ipcRenderer.removeListener('agent:conversations:update', handler);
  },
  listProjects: (workspacePath: string) => ipcRenderer.invoke('workspace:listProjects', workspacePath),
  createProject: (workspacePath: string, name: string) => ipcRenderer.invoke('project:create', workspacePath, name),
  openProject: (projectId: string) => ipcRenderer.invoke('project:open', projectId),
  shareProject: (projectId: string) => ipcRenderer.invoke('project:share', projectId),
  createDirectory: (input: CreateDirectoryInput) => ipcRenderer.invoke('directory:create', input),
  renameDirectory: (input: RenameDirectoryInput) => ipcRenderer.invoke('directory:rename', input),
  deleteDirectory: (projectId: string, directoryId: string, allowNonEmpty: boolean) =>
    ipcRenderer.invoke('directory:delete', projectId, directoryId, allowNonEmpty),
  openDirectoryInExplorer: (projectId: string, directoryId: string) =>
    ipcRenderer.invoke('directory:openInExplorer', projectId, directoryId),
  chooseAndAddLocalDirectory: (input) => ipcRenderer.invoke('directory:chooseAndAddLocal', input),
  addLocalDirectoryByPath: (input: AddLocalDirectoryInput) => ipcRenderer.invoke('directory:addLocalByPath', input),
  addRemoteDirectory: (input: AddRemoteDirectoryInput) => ipcRenderer.invoke('directory:addRemote', input),
  chooseAndAddLocalDocument: (input) => ipcRenderer.invoke('document:chooseAndAddLocal', input),
  addLocalDocumentByPath: (input: AddLocalDocumentInput) => ipcRenderer.invoke('document:addLocalByPath', input),
  addOnlineDocument: (input: AddOnlineDocumentInput) => ipcRenderer.invoke('document:addOnline', input),
  inspectDroppedPath: (path: string) => ipcRenderer.invoke('drag-drop:inspectPath', path),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  suggestOnlineDocumentTitle: (url: string) => ipcRenderer.invoke('online-document:suggestTitle', url),
  openDocument: (projectId: string, documentId: string) => ipcRenderer.invoke('document:open', projectId, documentId),
  getDocumentPreview: (projectId: string, documentId: string) =>
    ipcRenderer.invoke('document:getPreview', projectId, documentId),
  openDocumentInExplorer: (projectId: string, documentId: string) =>
    ipcRenderer.invoke('document:openInExplorer', projectId, documentId),
  renameDocument: (input: RenameDocumentInput) => ipcRenderer.invoke('document:rename', input),
  moveDocument: (input: MoveDocumentInput) => ipcRenderer.invoke('document:move', input),
  deleteDocument: (projectId: string, documentId: string) => ipcRenderer.invoke('document:delete', projectId, documentId),
  toggleFavorite: (projectId: string, documentId: string) =>
    ipcRenderer.invoke('document:toggleFavorite', projectId, documentId),
  showOnlineDocumentView: (url, bounds) => ipcRenderer.invoke('online-document-view:show', url, bounds),
  setOnlineDocumentViewBounds: (bounds) => ipcRenderer.invoke('online-document-view:set-bounds', bounds),
  setOnlineDocumentViewVisible: (visible) => ipcRenderer.invoke('online-document-view:set-visible', visible),
  hideOnlineDocumentView: () => ipcRenderer.invoke('online-document-view:hide'),
  clearOnlineDocumentSession: (url: string) => ipcRenderer.invoke('online-document-auth:clear-session', url),
  setSimpleModeDocked: (docked) => ipcRenderer.invoke('window:set-simple-mode-docked', docked),
  updateSimpleModeDockSnapshot: (snapshot) => ipcRenderer.invoke('window:update-simple-mode-dock-snapshot', snapshot),
  getSimpleModeDockSnapshot: () => ipcRenderer.invoke('window:get-simple-mode-dock-snapshot'),
  requestSimpleModeDockAction: (action) => ipcRenderer.invoke('window:request-simple-mode-dock-action', action),
  moveSimpleModeDockAlongEdge: (delta: SimpleModeDockMoveDelta) =>
    ipcRenderer.invoke('window:move-simple-mode-dock-along-edge', delta),
  onSimpleModeDockStateChange: (listener) => {
    const handler = (_event: IpcRendererEvent, docked: boolean): void => listener(docked);
    ipcRenderer.on('window:simple-mode-dock-state-changed', handler);
    return () => ipcRenderer.removeListener('window:simple-mode-dock-state-changed', handler);
  },
  onSimpleModeDockSnapshotChange: (listener) => {
    const handler = (_event: IpcRendererEvent, snapshot: SimpleModeDockSnapshot): void => listener(snapshot);
    ipcRenderer.on('window:simple-mode-dock-snapshot-changed', handler);
    return () => ipcRenderer.removeListener('window:simple-mode-dock-snapshot-changed', handler);
  },
  onSimpleModeDockAction: (listener) => {
    const handler = (_event: IpcRendererEvent, action: SimpleModeDockAction): void => listener(action);
    ipcRenderer.on('window:simple-mode-dock-action', handler);
    return () => ipcRenderer.removeListener('window:simple-mode-dock-action', handler);
  },
  onOnlineDocumentWindowOpen: (listener) => {
    const handler = (_event: IpcRendererEvent, url: string): void => listener(url);
    ipcRenderer.on('online-document:open-in-current-view', handler);
    return () => ipcRenderer.removeListener('online-document:open-in-current-view', handler);
  },
  onOnlineDocumentReload: (listener) => {
    const handler = (): void => listener();
    ipcRenderer.on('online-document:reload-current-view', handler);
    return () => ipcRenderer.removeListener('online-document:reload-current-view', handler);
  },
  onOnlineDocumentAuthEvent: (listener) => {
    const handler = (_event: IpcRendererEvent, authEvent: OnlineDocumentAuthEvent): void => listener(authEvent);
    ipcRenderer.on('online-document:auth-event', handler);
    return () => ipcRenderer.removeListener('online-document:auth-event', handler);
  }
};

contextBridge.exposeInMainWorld('projectDocs', api);
