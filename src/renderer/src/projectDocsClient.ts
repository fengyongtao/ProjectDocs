import { FIXED_STAGE_DEFINITIONS } from '../../shared/stages';
import { shouldUseOnlineDocumentNativeView } from '../../shared/onlinePreview';
import { DEFAULT_LAYOUT_SETTINGS, sanitizeLayoutSettings } from '../../shared/layoutSettings';
import type {
  AddOnlineDocumentInput,
  AddRemoteDirectoryInput,
  AgentConversation,
  AgentConversationMessage,
  CreateDirectoryInput,
  DocumentItem,
  ProjectDetails,
  ProjectDocsApi,
  ProjectInfo,
  CancelAgentConversationRunInput,
  CreateAgentConversationInput,
  DeleteAgentConversationInput,
  EditAgentConversationMessageInput,
  RenameAgentConversationInput,
  SendAgentConversationMessageInput,
  RenameDirectoryInput,
  RenameDocumentInput,
  MoveDocumentInput,
  TreeNode,
  WorkspaceSettings
} from '../../shared/types';

export type RuntimeMode = 'electron' | 'browser-demo';

export interface ProjectDocsClient {
  api: ProjectDocsApi;
  runtimeMode: RuntimeMode;
}

export function createProjectDocsClient(electronApi: ProjectDocsApi | undefined): ProjectDocsClient {
  if (electronApi) {
    return {
      api: electronApi,
      runtimeMode: 'electron'
    };
  }

  return {
    api: createBrowserDemoApi(),
    runtimeMode: 'browser-demo'
  };
}

function createBrowserDemoApi(): ProjectDocsApi {
  const state: {
    settings: WorkspaceSettings;
    projects: ProjectInfo[];
    details: Map<string, ProjectDetails>;
    conversations: Map<string, AgentConversation[]>;
  } = {
    settings: {
      workspacePath: 'BrowserDemoWorkspace',
      lastProjectId: null,
      layout: DEFAULT_LAYOUT_SETTINGS,
      hotkey: {
        enabled: true,
        toggleWindowShortcut: 'CommandOrControl+Alt+D'
      }
    },
    projects: [],
    details: new Map<string, ProjectDetails>(),
    conversations: new Map<string, AgentConversation[]>()
  };

  return {
    getSettings: async () => state.settings,
    chooseWorkspace: async () => state.settings,
    updateLayout: async (settings) => {
      state.settings = { ...state.settings, layout: sanitizeLayoutSettings(settings) };
      return state.settings;
    },
    updateHotkey: async (settings) => {
      state.settings = { ...state.settings, hotkey: settings };
      return state.settings;
    },
    getAgentSettings: async () => ({
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4.1-mini',
      apiKeyConfigured: false
    }),
    updateAgentSettings: async (input) => ({
      provider: input.provider,
      baseUrl: input.baseUrl,
      model: input.model,
      apiKeyConfigured: Boolean(input.apiKey) && !input.clearApiKey
    }),
    askAgent: async () => ({
      content: '浏览器演示模式不调用大模型 API，请在 Electron 客户端中使用智能问答。',
      sources: [],
      truncated: false,
      omittedDocumentCount: 0
    }),
    listAgentConversations: async (projectId: string) => state.conversations.get(projectId) ?? [],
    createAgentConversation: async (input: CreateAgentConversationInput) => {
      const createdAt = nowIso();
      const conversation: AgentConversation = {
        id: createId('agent-conversation'),
        projectId: input.projectId,
        title: `会话 ${(state.conversations.get(input.projectId)?.length ?? 0) + 1}`,
        contextSelections: input.contextSelections,
        status: 'idle',
        messageCount: 0,
        createdAt,
        updatedAt: createdAt,
        messages: []
      };
      const list = state.conversations.get(input.projectId) ?? [];
      state.conversations.set(input.projectId, [...list, conversation]);
      return conversation;
    },
    getAgentConversation: async (projectId: string, conversationId: string) => {
      const conversation = state.conversations.get(projectId)?.find((item: AgentConversation) => item.id === conversationId);
      if (!conversation) {
        throw new Error(`无法找到会话 ${conversationId}`);
      }
      return conversation;
    },
    renameAgentConversation: async (input: RenameAgentConversationInput) => {
      const list = state.conversations.get(input.projectId) ?? [];
      const index = list.findIndex((item: AgentConversation) => item.id === input.conversationId);
      if (index === -1) {
        throw new Error(`无法找到会话 ${input.conversationId}`);
      }
      const conversation = list[index];
      conversation.title = input.title;
      conversation.updatedAt = nowIso();
      state.conversations.set(input.projectId, [...list.slice(0, index), conversation, ...list.slice(index + 1)]);
      return conversation;
    },
    deleteAgentConversation: async (input: DeleteAgentConversationInput) => {
      const list = state.conversations.get(input.projectId) ?? [];
      state.conversations.set(
        input.projectId,
        list.filter((item: AgentConversation) => item.id !== input.conversationId)
      );
      return;
    },
    sendAgentConversationMessage: async (input: SendAgentConversationMessageInput) => {
      const list = state.conversations.get(input.projectId) ?? [];
      const index = list.findIndex((item: AgentConversation) => item.id === input.conversationId);
      if (index === -1) {
        throw new Error(`无法找到会话 ${input.conversationId}`);
      }
      const conversation = list[index];
      const now = nowIso();
      const userMessage: AgentConversationMessage = {
        id: createId('agent-message'),
        role: 'user',
        content: input.question,
        createdAt: now,
        status: 'completed'
      };
      const assistantMessage: AgentConversationMessage = {
        id: createId('agent-message'),
        role: 'assistant',
        content: '当前演示环境暂不支持发送问题给模型，请在 Electron 客户端完成对话。',
        createdAt: nowIso(),
        status: 'completed'
      };
      conversation.messages.push(userMessage, assistantMessage);
      conversation.messageCount = conversation.messages.length;
      conversation.updatedAt = nowIso();
      state.conversations.set(input.projectId, [...list.slice(0, index), conversation, ...list.slice(index + 1)]);
      return conversation;
    },
    cancelAgentConversationRun: async (input: CancelAgentConversationRunInput) => {
      const conversation = state.conversations
        .get(input.projectId)
        ?.find((item: AgentConversation) => item.id === input.conversationId);
      if (!conversation) {
        throw new Error(`无法找到会话 ${input.conversationId}`);
      }
      conversation.status = 'cancelled';
      conversation.updatedAt = nowIso();
      return conversation;
    },
    editAgentConversationMessage: async (input: EditAgentConversationMessageInput) => {
      const list = state.conversations.get(input.projectId) ?? [];
      const index = list.findIndex((item: AgentConversation) => item.id === input.conversationId);
      if (index === -1) {
        throw new Error(`无法找到会话 ${input.conversationId}`);
      }
      const conversation = list[index];
      const messageIndex = conversation.messages.findIndex((message) => message.id === input.messageId);
      if (messageIndex >= 0) {
        conversation.messages = conversation.messages.slice(0, messageIndex);
      }
      const now = nowIso();
      conversation.messages.push(
        {
          id: createId('agent-message'),
          role: 'user',
          content: input.question,
          createdAt: now,
          status: 'completed'
        },
        {
          id: createId('agent-message'),
          role: 'assistant',
          content: '当前演示环境暂不支持编辑重发，请在 Electron 客户端完成对话。',
          createdAt: nowIso(),
          status: 'completed'
        }
      );
      conversation.messageCount = conversation.messages.length;
      conversation.updatedAt = nowIso();
      state.conversations.set(input.projectId, [...list.slice(0, index), conversation, ...list.slice(index + 1)]);
      return conversation;
    },
    onAgentConversationUpdate: () => () => undefined,
    listProjects: async () => state.projects,
    createProject: async (_workspacePath, name) => {
      const createdAt = nowIso();
      const project: ProjectInfo = {
        id: createId('project'),
        name,
        path: `BrowserDemoWorkspace/${name}`,
        createdAt,
        updatedAt: createdAt
      };
      const details: ProjectDetails = {
        project,
        treeNodes: createStageNodes(createdAt),
        documents: []
      };
      state.projects.push(project);
      state.details.set(project.id, details);
      state.settings = { ...state.settings, lastProjectId: project.id };
      return project;
    },
    openProject: async (projectId) => requireDetails(state.details, projectId),
    shareProject: async () => undefined,
    createDirectory: async (input) => mutateDetails(state.details, input.projectId, (details) => createDirectory(details, input)),
    renameDirectory: async (input) => mutateDetails(state.details, input.projectId, (details) => renameDirectory(details, input)),
    deleteDirectory: async (projectId, directoryId, allowNonEmpty) =>
      mutateDetails(state.details, projectId, (details) => deleteDirectory(details, directoryId, allowNonEmpty)),
    openDirectoryInExplorer: async () => undefined,
    chooseAndAddLocalDirectory: async (input) =>
      mutateDetails(state.details, input.projectId, (details) => {
        const parent = requireNode(details, input.directoryId);
        const directory = createDirectoryNode(details, parent, '演示本地目录');
        details.treeNodes.push(directory);
        details.documents.push(
          createDocument(directory, '演示目录文档', 'local', toProjectRelativePath(directory.relativePath, '演示目录文档.md'))
        );
      }),
    addLocalDirectoryByPath: async (input) =>
      mutateDetails(state.details, input.projectId, (details) => {
        const parent = requireNode(details, input.directoryId);
        const name = input.sourceDirectoryPath.split(/[\\/]/).filter(Boolean).at(-1) || '拖入目录';
        const directory = createDirectoryNode(details, parent, name);
        details.treeNodes.push(directory);
      }),
    addRemoteDirectory: async (input) =>
      mutateDetails(state.details, input.projectId, (details) => addRemoteDirectory(details, input)),
    chooseAndAddLocalDocument: async (input) =>
      mutateDetails(state.details, input.projectId, (details) => {
        const directory = requireNode(details, input.directoryId);
        const title = input.title?.trim() || '演示本地文档';
        details.documents.push(
          createDocument(directory, title, 'local', toProjectRelativePath(directory.relativePath, `${title}.md`), input.tags, input.note)
        );
      }),
    addLocalDocumentByPath: async (input) =>
      mutateDetails(state.details, input.projectId, (details) => {
        const directory = requireNode(details, input.directoryId);
        const pathName = input.sourceFilePath.split(/[\\/]/).filter(Boolean).at(-1) || '拖入文档';
        const title = input.title?.trim() || pathName.replace(/\.[^.]+$/, '');
        details.documents.push(
          createDocument(directory, title, 'local', toProjectRelativePath(directory.relativePath, pathName), input.tags, input.note)
        );
      }),
    addOnlineDocument: async (input) =>
      mutateDetails(state.details, input.projectId, (details) => {
        const directory = requireNode(details, input.directoryId);
        details.documents.push(
          createDocument(
            directory,
            input.title,
            'online',
            toProjectRelativePath(directory.relativePath, `${input.title}.url`),
            input.tags,
            input.note,
            input.url
          )
        );
      }),
    inspectDroppedPath: async (path) => ({
      path,
      kind: path.endsWith('/') || path.endsWith('\\') ? 'directory' : 'file',
      isRemote: path.startsWith('\\\\'),
      name: path.split(/[\\/]/).filter(Boolean).at(-1) || path
    }),
    getPathForFile: (file) => file.name,
    suggestOnlineDocumentTitle: async (url) => deriveUrlTitle(url),
    openDocument: async (projectId, documentId) =>
      mutateDetails(state.details, projectId, (details) => {
        const document = requireDocument(details, documentId);
        document.lastOpenedAt = nowIso();
        document.updatedAt = document.lastOpenedAt;
      }),
    getDocumentPreview: async (projectId, documentId) => {
      const details = requireDetails(state.details, projectId);
      const document = requireDocument(details, documentId);
      if (document.kind === 'online' && document.url) {
        return {
          documentId: document.id,
          title: document.title,
          kind: shouldUseOnlineDocumentNativeView(document.url) ? 'online-native' : 'online',
          url: document.url
        };
      }
      return {
        documentId: document.id,
        title: document.title,
        kind: 'unsupported',
        externalPath: document.projectRelativePath,
        reason: '浏览器演示模式不读取本地文件，请在 Electron 客户端中预览'
      };
    },
    openDocumentInExplorer: async () => undefined,
    renameDocument: async (input) => mutateDetails(state.details, input.projectId, (details) => renameDocument(details, input)),
    moveDocument: async (input) => mutateDetails(state.details, input.projectId, (details) => moveDocument(details, input)),
    deleteDocument: async (projectId, documentId) =>
      mutateDetails(state.details, projectId, (details) => {
        details.documents = details.documents.filter((document) => document.id !== documentId);
      }),
    toggleFavorite: async (projectId, documentId) =>
      mutateDetails(state.details, projectId, (details) => {
        const document = requireDocument(details, documentId);
        document.favorite = !document.favorite;
        document.updatedAt = nowIso();
    }),
    showOnlineDocumentView: async () => undefined,
    setOnlineDocumentViewBounds: async () => undefined,
    setOnlineDocumentViewVisible: async () => undefined,
    hideOnlineDocumentView: async () => undefined,
    clearOnlineDocumentSession: async () => ({
      status: 'cleared',
      platformId: null,
      occurredAt: nowIso()
    }),
    setSimpleModeDocked: async () => undefined,
    updateSimpleModeDockSnapshot: async () => undefined,
    getSimpleModeDockSnapshot: async () => ({
      projectName: null,
      projectLabel: '项目',
      errorMessage: null
    }),
    requestSimpleModeDockAction: async () => undefined,
    moveSimpleModeDockAlongEdge: async () => undefined,
    onSimpleModeDockStateChange: () => () => undefined,
    onSimpleModeDockSnapshotChange: () => () => undefined,
    onSimpleModeDockAction: () => () => undefined,
    onOnlineDocumentWindowOpen: () => () => undefined,
    onOnlineDocumentReload: () => () => undefined,
    onOnlineDocumentAuthEvent: () => () => undefined
  };
}

function createStageNodes(createdAt: string): TreeNode[] {
  return FIXED_STAGE_DEFINITIONS.map((stage) => ({
    id: stage.id,
    name: stage.name,
    parentId: null,
    stageType: stage.type,
    relativePath: stage.name,
    isFixed: true,
    sortOrder: stage.sortOrder,
    createdAt,
    updatedAt: createdAt
  }));
}

function createDirectory(details: ProjectDetails, input: CreateDirectoryInput): void {
  const parent = input.parentId ? requireNode(details, input.parentId) : null;
  details.treeNodes.push(createDirectoryNode(details, parent, input.name));
}

function addRemoteDirectory(details: ProjectDetails, input: AddRemoteDirectoryInput): void {
  const parent = requireNode(details, input.parentId);
  const remotePath = input.remotePath.trim();
  const name = input.name?.trim() || remotePath.split(/[\\/]/).filter(Boolean).at(-1) || '远程目录';
  const createdAt = nowIso();
  details.treeNodes.push({
    id: createId('directory'),
    name,
    parentId: parent.id,
    stageType: parent.stageType,
    relativePath: toProjectRelativePath(parent.relativePath, `${name}.url`),
    directoryKind: 'remote',
    remotePath,
    isFixed: false,
    sortOrder: details.treeNodes.filter((node) => node.parentId === parent.id).length * 10 + 10,
    createdAt,
    updatedAt: createdAt
  });
}

function createDirectoryNode(details: ProjectDetails, parent: TreeNode | null, name: string): TreeNode {
  const createdAt = nowIso();
  const parentId = parent?.id ?? null;
  return {
    id: createId('directory'),
    name,
    parentId,
    stageType: parent?.stageType ?? FIXED_STAGE_DEFINITIONS[0].type,
    relativePath: toProjectRelativePath(parent?.relativePath ?? '', name),
    directoryKind: 'local',
    isFixed: false,
    sortOrder: details.treeNodes.filter((node) => node.parentId === parentId).length * 10 + 10,
    createdAt,
    updatedAt: createdAt
  };
}

function renameDirectory(details: ProjectDetails, input: RenameDirectoryInput): void {
  const directory = requireNode(details, input.directoryId);
  if (directory.isFixed) {
    throw new Error('固定阶段目录不能重命名');
  }

  const parentRelativePath = directory.parentId ? requireNode(details, directory.parentId).relativePath : '';
  const oldPrefix = `${directory.relativePath}/`;
  const newRelativePath = toProjectRelativePath(parentRelativePath, input.name);
  const newPrefix = `${newRelativePath}/`;

  directory.name = input.name;
  directory.relativePath = newRelativePath;
  directory.updatedAt = nowIso();

  for (const child of details.treeNodes) {
    if (child.id !== directory.id && child.relativePath.startsWith(oldPrefix)) {
      child.relativePath = `${newPrefix}${child.relativePath.slice(oldPrefix.length)}`;
      child.updatedAt = nowIso();
    }
  }

  for (const document of details.documents) {
    if (document.projectRelativePath.startsWith(oldPrefix)) {
      document.projectRelativePath = `${newPrefix}${document.projectRelativePath.slice(oldPrefix.length)}`;
      document.updatedAt = nowIso();
    }
  }
}

function deleteDirectory(details: ProjectDetails, directoryId: string, allowNonEmpty: boolean): void {
  const directory = requireNode(details, directoryId);
  if (directory.isFixed) {
    throw new Error('固定阶段目录不能删除');
  }

  const descendantIds = collectDescendantIds(details.treeNodes, directoryId);
  const affectedIds = new Set([directoryId, ...descendantIds]);
  const hasChildren = details.treeNodes.some((node) => affectedIds.has(node.parentId ?? ''));
  const hasDocuments = details.documents.some((document) => affectedIds.has(document.directoryId));

  if ((hasChildren || hasDocuments) && !allowNonEmpty) {
    throw new Error('目录非空，删除前需要确认');
  }

  details.treeNodes = details.treeNodes.filter((node) => !affectedIds.has(node.id));
  details.documents = details.documents.filter((document) => !affectedIds.has(document.directoryId));
}

function renameDocument(details: ProjectDetails, input: RenameDocumentInput): void {
  const document = requireDocument(details, input.documentId);
  const directory = requireNode(details, document.directoryId);
  document.title = input.title;
  document.projectRelativePath = toProjectRelativePath(directory.relativePath, `${input.title}${getFileExtension(document.projectRelativePath)}`);
  document.updatedAt = nowIso();
}

function moveDocument(details: ProjectDetails, input: MoveDocumentInput): void {
  const document = requireDocument(details, input.documentId);
  const targetDirectory = requireNode(details, input.targetDirectoryId);
  if (targetDirectory.directoryKind === 'remote') {
    throw new Error('远程目录不能作为移动目标');
  }
  if (document.storageType === 'RemoteFile') {
    throw new Error('远程目录中的文件不能移动');
  }
  if (document.directoryId === targetDirectory.id) {
    return;
  }

  document.directoryId = targetDirectory.id;
  document.projectRelativePath = toProjectRelativePath(
    targetDirectory.relativePath,
    document.projectRelativePath.split('/').at(-1) ?? document.title
  );
  document.updatedAt = new Date().toISOString();
}

function createDocument(
  directory: TreeNode,
  title: string,
  kind: 'local' | 'online',
  projectRelativePath: string,
  tags: string[] = [],
  note = '',
  url?: string
): DocumentItem {
  const createdAt = nowIso();
  return {
    id: createId('document'),
    title,
    kind,
    storageType: kind === 'online' ? 'OnlineShortcut' : 'MarkdownFile',
    directoryId: directory.id,
    projectRelativePath,
    url,
    tags,
    note,
    createdAt,
    updatedAt: createdAt,
    lastOpenedAt: null,
    favorite: false
  };
}

function mutateDetails(
  detailsById: Map<string, ProjectDetails>,
  projectId: string,
  action: (details: ProjectDetails) => void
): ProjectDetails {
  const details = requireDetails(detailsById, projectId);
  action(details);
  details.project.updatedAt = nowIso();
  return details;
}

function requireDetails(detailsById: Map<string, ProjectDetails>, projectId: string): ProjectDetails {
  const details = detailsById.get(projectId);
  if (!details) {
    throw new Error(`无法找到项目：${projectId}`);
  }
  return details;
}

function requireNode(details: ProjectDetails, directoryId: string): TreeNode {
  const node = details.treeNodes.find((candidate) => candidate.id === directoryId);
  if (!node) {
    throw new Error(`无法找到目录：${directoryId}`);
  }
  return node;
}

function requireDocument(details: ProjectDetails, documentId: string): DocumentItem {
  const document = details.documents.find((candidate) => candidate.id === documentId);
  if (!document) {
    throw new Error(`无法找到文档：${documentId}`);
  }
  return document;
}

function collectDescendantIds(nodes: TreeNode[], parentId: string): string[] {
  const children = nodes.filter((node) => node.parentId === parentId);
  return children.flatMap((child) => [child.id, ...collectDescendantIds(nodes, child.id)]);
}

function createId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function toProjectRelativePath(...parts: string[]): string {
  return parts.filter(Boolean).join('/').replaceAll('\\', '/');
}

function getFileExtension(path: string): string {
  const fileName = path.split('/').pop() ?? path;
  const dotIndex = fileName.lastIndexOf('.');
  return dotIndex >= 0 ? fileName.slice(dotIndex) : '';
}

function deriveUrlTitle(url: string): string {
  try {
    const parsedUrl = new URL(url);
    const lastPathSegment = decodeURIComponent(parsedUrl.pathname.split('/').filter(Boolean).at(-1) ?? '');
    return lastPathSegment || parsedUrl.hostname || url;
  } catch {
    return url;
  }
}
