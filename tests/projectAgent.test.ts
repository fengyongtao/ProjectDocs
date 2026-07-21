import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectDetails } from '../src/shared/types';
import { askProjectAgent } from '../src/main/services/projectAgent';

describe('projectAgent', () => {
  let projectPath: string;

  beforeEach(async () => {
    projectPath = await mkdtemp(join(tmpdir(), 'project-docs-agent-'));
    await mkdir(join(projectPath, '需求', '接口'), { recursive: true });
    await writeFile(join(projectPath, '需求', '范围.md'), '# 范围\n只支持项目内问答', 'utf-8');
    await writeFile(join(projectPath, '需求', '接口', 'API.md'), '# API\n使用兼容接口', 'utf-8');
    await writeFile(join(projectPath, '其他.txt'), '不属于选中目录', 'utf-8');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(projectPath, { recursive: true, force: true });
  });

  it('includes selected directory and descendant documents only', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '回答' } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const answer = await askProjectAgent(createProjectDetails(projectPath), {
      projectId: 'project-1',
      scope: { type: 'directory', directoryId: 'requirements' },
      question: '项目范围是什么？',
      history: []
    }, createModelConfig());

    expect(answer.sources.map((source) => source.documentId)).toEqual(['scope', 'api']);
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { messages: Array<{ content: string }> };
    const context = request.messages[1]?.content ?? '';
    expect(context).toContain('只支持项目内问答');
    expect(context).toContain('使用兼容接口');
    expect(context).not.toContain('不属于选中目录');
  });

  it('reports non-text files as metadata-only sources', async () => {
    await writeFile(join(projectPath, '需求', '示意图.png'), Buffer.from([1, 2, 3]));
    const details = createProjectDetails(projectPath);
    details.documents.push({
      id: 'image',
      title: '示意图',
      kind: 'local',
      storageType: 'ImageFile',
      directoryId: 'requirements',
      projectRelativePath: '需求/示意图.png',
      tags: [],
      note: '',
      createdAt: '2026-07-21T00:00:00.000Z',
      updatedAt: '2026-07-21T00:00:00.000Z',
      lastOpenedAt: null,
      favorite: false
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '回答' } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const answer = await askProjectAgent(details, {
      projectId: 'project-1',
      scope: { type: 'document', documentId: 'image' },
      question: '这是什么？',
      history: []
    }, createModelConfig());

    expect(answer.sources[0]).toMatchObject({ documentId: 'image', contentIncluded: false });
    expect(answer.sources[0]?.reason).toContain('不提取正文');
  });

  it('keeps API failures traceable', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      error: { message: 'invalid key' }
    }), { status: 401, headers: { 'Content-Type': 'application/json' } }));

    await expect(askProjectAgent(createProjectDetails(projectPath), {
      projectId: 'project-1',
      scope: { type: 'document', documentId: 'scope' },
      question: '范围是什么？',
      history: []
    }, createModelConfig())).rejects.toThrow('大模型 API 返回 401：invalid key');
  });
});

function createModelConfig(): { baseUrl: string; model: string; apiKey: string } {
  return { baseUrl: 'https://example.com/v1', model: 'test-model', apiKey: 'secret' };
}

function createProjectDetails(projectPath: string): ProjectDetails {
  const timestamp = '2026-07-21T00:00:00.000Z';
  return {
    project: { id: 'project-1', name: '测试项目', path: projectPath, createdAt: timestamp, updatedAt: timestamp },
    treeNodes: [
      {
        id: 'requirements', name: '需求', parentId: null, stageType: 'requirements', relativePath: '需求',
        isFixed: true, sortOrder: 10, createdAt: timestamp, updatedAt: timestamp
      },
      {
        id: 'api-directory', name: '接口', parentId: 'requirements', stageType: 'requirements', relativePath: '需求/接口',
        isFixed: false, sortOrder: 10, createdAt: timestamp, updatedAt: timestamp
      },
      {
        id: 'other-directory', name: '其他', parentId: null, stageType: 'development', relativePath: '.',
        isFixed: false, sortOrder: 20, createdAt: timestamp, updatedAt: timestamp
      }
    ],
    documents: [
      createDocument('scope', '范围', 'requirements', '需求/范围.md', timestamp),
      createDocument('api', 'API', 'api-directory', '需求/接口/API.md', timestamp),
      createDocument('other', '其他', 'other-directory', '其他.txt', timestamp)
    ]
  };
}

function createDocument(id: string, title: string, directoryId: string, path: string, timestamp: string) {
  return {
    id,
    title,
    kind: 'local' as const,
    storageType: 'MarkdownFile' as const,
    directoryId,
    projectRelativePath: path,
    tags: [],
    note: '',
    createdAt: timestamp,
    updatedAt: timestamp,
    lastOpenedAt: null,
    favorite: false
  };
}
