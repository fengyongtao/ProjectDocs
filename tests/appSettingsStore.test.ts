import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { beforeEach, describe, expect, test } from 'vitest';
import { AppSettingsStore } from '../src/main/services/appSettingsStore';

describe('AppSettingsStore', () => {
  let settingsPath: string;
  let store: AppSettingsStore;

  beforeEach(async () => {
    const directory = await mkdtemp(join(tmpdir(), 'project-docs-settings-'));
    settingsPath = join(directory, 'settings.json');
    store = new AppSettingsStore(settingsPath);
  });

  test('creates default settings when the file is missing', async () => {
    const settings = await store.getSettings();

    expect(settings).toEqual({
      workspacePath: null,
      lastProjectId: null,
      layout: {
        sidebarWidth: 286,
        agentPanelWidth: 400,
        sidebarOpen: true,
        documentDetailsOpen: true,
        inspectorOpen: true,
        mode: 'simple',
        edgeSnapEnabled: true
      },
      hotkey: {
        enabled: true,
        toggleWindowShortcut: 'CommandOrControl+Alt+D'
      }
    });
    await expect(readFile(settingsPath, 'utf-8')).resolves.toContain('CommandOrControl+Alt+D');
  });

  test('updates workspace fields without losing defaults', async () => {
    const settings = await store.updateSettings({
      workspacePath: 'D:/docs',
      lastProjectId: 'project-1'
    });

    expect(settings.workspacePath).toBe('D:/docs');
    expect(settings.lastProjectId).toBe('project-1');
    expect(settings.layout.sidebarWidth).toBe(286);
    expect(settings.layout.sidebarOpen).toBe(true);
    expect(settings.layout.documentDetailsOpen).toBe(true);
    expect(settings.layout.inspectorOpen).toBe(true);
    expect(settings.layout.mode).toBe('simple');
    expect(settings.layout.edgeSnapEnabled).toBe(true);
    expect(settings.hotkey.toggleWindowShortcut).toBe('CommandOrControl+Alt+D');
  });

  test('sanitizes hotkey settings before writing updates', async () => {
    const settings = await store.updateSettings({
      hotkey: {
        enabled: true,
        toggleWindowShortcut: 'ctrl + alt + a + b'
      }
    });

    expect(settings.hotkey).toEqual({
      enabled: true,
      toggleWindowShortcut: 'CommandOrControl+Alt+D'
    });
  });

  test('sanitizes and persists sidebar width updates', async () => {
    const settings = await store.updateSettings({
      layout: {
        sidebarWidth: 480,
        agentPanelWidth: 520,
        sidebarOpen: false,
        documentDetailsOpen: false,
        inspectorOpen: false,
        mode: 'simple',
        edgeSnapEnabled: false
      }
    });

    expect(settings.layout.sidebarWidth).toBe(480);
    expect(settings.layout.agentPanelWidth).toBe(520);
    expect(settings.layout.sidebarOpen).toBe(false);
    expect(settings.layout.documentDetailsOpen).toBe(false);
    expect(settings.layout.inspectorOpen).toBe(false);
    expect(settings.layout.mode).toBe('simple');
    expect(settings.layout.edgeSnapEnabled).toBe(false);
    await expect(readFile(settingsPath, 'utf-8')).resolves.toContain('"sidebarWidth": 480');
    await expect(readFile(settingsPath, 'utf-8')).resolves.toContain('"sidebarOpen": false');
    await expect(readFile(settingsPath, 'utf-8')).resolves.toContain('"documentDetailsOpen": false');
    await expect(readFile(settingsPath, 'utf-8')).resolves.toContain('"inspectorOpen": false');
    await expect(readFile(settingsPath, 'utf-8')).resolves.toContain('"mode": "simple"');
    await expect(readFile(settingsPath, 'utf-8')).resolves.toContain('"edgeSnapEnabled": false');
  });
});
