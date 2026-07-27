import { describe, expect, test } from 'vitest';
import {
  parseAddLocalDirectoryInput,
  parseAddLocalDocumentInput,
  parseAskAgentInput,
  parseCreateProjectInput,
  parseInspectDroppedPathInput,
  parseSendAgentConversationMessageInput
} from '../src/main/services/ipcValidation';

describe('ipc validation', () => {
  test('parseInspectDroppedPathInput trims valid path and rejects invalid values', () => {
    expect(parseInspectDroppedPathInput('  C:\\docs\\a.md  ')).toBe('C:\\docs\\a.md');

    expect(() => parseInspectDroppedPathInput('')).toThrow('非法 IPC 参数');
    expect(() => parseInspectDroppedPathInput('   ')).toThrow('非法 IPC 参数');
    expect(() => parseInspectDroppedPathInput(123)).toThrow('非法 IPC 参数');
    expect(() => parseInspectDroppedPathInput('C:\\docs\u0000\\a.md')).toThrow('非法 IPC 参数');
  });

  test('parseAddLocalDirectoryInput keeps only the declared shape', () => {
    const parsed = parseAddLocalDirectoryInput({
      projectId: 'p1',
      directoryId: 'd1',
      sourceDirectoryPath: 'C:\\source',
      extra: 'dropped'
    });

    expect(parsed).toEqual({
      projectId: 'p1',
      directoryId: 'd1',
      sourceDirectoryPath: 'C:\\source'
    });

    expect(() => parseAddLocalDirectoryInput(null)).toThrow('非法 IPC 参数');
    expect(() => parseAddLocalDirectoryInput({ projectId: 'p1', directoryId: 'd1' })).toThrow('非法 IPC 参数');
    expect(() =>
      parseAddLocalDirectoryInput({ projectId: 'p1', directoryId: 'd1', sourceDirectoryPath: 42 })
    ).toThrow('非法 IPC 参数');
  });

  test('parseAddLocalDocumentInput validates required and optional fields', () => {
    const parsed = parseAddLocalDocumentInput({
      projectId: 'p1',
      directoryId: 'd1',
      sourceFilePath: 'C:\\a.md',
      title: '文档',
      tags: ['需求'],
      note: '备注'
    });

    expect(parsed).toEqual({
      projectId: 'p1',
      directoryId: 'd1',
      sourceFilePath: 'C:\\a.md',
      title: '文档',
      tags: ['需求'],
      note: '备注'
    });

    expect(
      parseAddLocalDocumentInput({ projectId: 'p1', directoryId: 'd1', sourceFilePath: 'C:\\a.md' }).tags
    ).toBeUndefined();

    expect(() =>
      parseAddLocalDocumentInput({ projectId: 'p1', directoryId: 'd1', sourceFilePath: '' })
    ).toThrow('非法 IPC 参数');
    expect(() =>
      parseAddLocalDocumentInput({ projectId: 'p1', directoryId: 'd1', sourceFilePath: 'C:\\a.md', tags: [1] })
    ).toThrow('非法 IPC 参数');
  });

  test('parseCreateProjectInput requires non-empty workspace path and name', () => {
    expect(parseCreateProjectInput('C:\\workspace', ' 新项目 ')).toEqual({
      workspacePath: 'C:\\workspace',
      name: '新项目'
    });

    expect(() => parseCreateProjectInput(undefined, '新项目')).toThrow('非法 IPC 参数');
    expect(() => parseCreateProjectInput('C:\\workspace', '   ')).toThrow('非法 IPC 参数');
  });

  test('parseAskAgentInput validates selections and history entries', () => {
    const parsed = parseAskAgentInput({
      projectId: 'p1',
      contextSelections: [{ kind: 'document', id: 'doc-1' }],
      question: '这个项目做什么？',
      history: [
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '你好，请提问。' }
      ]
    });

    expect(parsed.contextSelections).toEqual([{ kind: 'document', id: 'doc-1' }]);
    expect(parsed.history).toHaveLength(2);

    expect(() => parseAskAgentInput(undefined)).toThrow('非法 IPC 参数');
    expect(() =>
      parseAskAgentInput({ projectId: 'p1', contextSelections: [{ kind: 'file', id: 'x' }], question: 'q', history: [] })
    ).toThrow('非法 IPC 参数');
    expect(() =>
      parseAskAgentInput({ projectId: 'p1', contextSelections: [], question: 'q', history: [{ role: 'system', content: 'x' }] })
    ).toThrow('非法 IPC 参数');
    expect(() =>
      parseAskAgentInput({ projectId: 'p1', contextSelections: [], question: '', history: [] })
    ).toThrow('非法 IPC 参数');
  });

  test('parseSendAgentConversationMessageInput requires all identifiers and question', () => {
    expect(
      parseSendAgentConversationMessageInput({ projectId: 'p1', conversationId: 'c1', question: 'q' })
    ).toEqual({ projectId: 'p1', conversationId: 'c1', question: 'q' });

    expect(() =>
      parseSendAgentConversationMessageInput({ projectId: 'p1', conversationId: '', question: 'q' })
    ).toThrow('非法 IPC 参数');
    expect(() => parseSendAgentConversationMessageInput('p1')).toThrow('非法 IPC 参数');
  });
});
