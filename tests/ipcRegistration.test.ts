import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, test } from 'vitest';

const PRELOAD_SOURCE_PATH = 'src/preload/index.ts';
const MAIN_SOURCE_PATH = 'src/main/index.ts';

function extractChannels(source: string, pattern: RegExp): string[] {
  const channels: string[] = [];
  for (const match of source.matchAll(pattern)) {
    channels.push(match[1]);
  }
  return channels;
}

const invokePattern = /ipcRenderer\s*\.\s*invoke\(\s*['"]([^'"]+)['"]/g;
const listenPattern = /ipcRenderer\s*\.\s*on\(\s*['"]([^'"]+)['"]/g;
const handlePattern = /ipcMain\s*\.\s*handle\(\s*['"]([^'"]+)['"]/g;
const sendPattern = /\.send\(\s*['"]([^'"]+)['"]/g;

let preloadInvokeChannels: string[] = [];
let preloadListenChannels: string[] = [];
let mainHandleChannels: string[] = [];
let mainSendChannels: string[] = [];

beforeAll(async () => {
  const preloadSource = await readFile(PRELOAD_SOURCE_PATH, 'utf-8');
  const mainSource = await readFile(MAIN_SOURCE_PATH, 'utf-8');

  preloadInvokeChannels = extractChannels(preloadSource, invokePattern);
  preloadListenChannels = extractChannels(preloadSource, listenPattern);
  mainHandleChannels = extractChannels(mainSource, handlePattern);
  mainSendChannels = extractChannels(mainSource, sendPattern);
});

describe('IPC handler registration', () => {
  test('source extraction finds a plausible number of channels', () => {
    expect(preloadInvokeChannels.length).toBeGreaterThanOrEqual(30);
    expect(mainHandleChannels.length).toBeGreaterThanOrEqual(30);
    expect(preloadListenChannels.length).toBeGreaterThanOrEqual(5);
  });

  test('every channel invoked by preload has a matching ipcMain.handle registration', () => {
    const registered = new Set(mainHandleChannels);
    const missing = [...new Set(preloadInvokeChannels)].filter((channel) => !registered.has(channel));
    expect(missing, `preload invokes channels without main handlers: ${missing.join(', ')}`).toEqual([]);
  });

  test('every ipcMain.handle channel is invoked by preload', () => {
    const invoked = new Set(preloadInvokeChannels);
    const orphaned = [...new Set(mainHandleChannels)].filter((channel) => !invoked.has(channel));
    expect(orphaned, `main registers handlers no preload channel invokes: ${orphaned.join(', ')}`).toEqual([]);
  });

  test('every event channel preload listens on is sent by the main process', () => {
    const sent = new Set(mainSendChannels);
    const missing = [...new Set(preloadListenChannels)].filter((channel) => !sent.has(channel));
    expect(missing, `preload listens on channels main never sends: ${missing.join(', ')}`).toEqual([]);
  });

  test('no channel is registered by ipcMain.handle more than once', () => {
    const seen = new Set<string>();
    const duplicates = mainHandleChannels.filter((channel) => {
      if (seen.has(channel)) {
        return true;
      }
      seen.add(channel);
      return false;
    });
    expect(duplicates, `duplicate ipcMain.handle registrations: ${duplicates.join(', ')}`).toEqual([]);
  });

  test('core handlers for settings, project, document and agent flows are registered', () => {
    const registered = new Set(mainHandleChannels);
    const coreChannels = [
      'settings:get',
      'settings:chooseWorkspace',
      'settings:updateLayout',
      'settings:updateHotkey',
      'workspace:listProjects',
      'project:create',
      'project:open',
      'project:share',
      'directory:create',
      'directory:rename',
      'directory:delete',
      'document:open',
      'document:getPreview',
      'document:rename',
      'document:move',
      'document:delete',
      'document:toggleFavorite',
      'agent:getSettings',
      'agent:updateSettings',
      'agent:ask',
      'agent:conversations:list',
      'agent:conversations:create',
      'agent:conversations:send',
      'agent:conversations:cancel'
    ];
    const missing = coreChannels.filter((channel) => !registered.has(channel));
    expect(missing, `core channels missing main handlers: ${missing.join(', ')}`).toEqual([]);
  });
});
