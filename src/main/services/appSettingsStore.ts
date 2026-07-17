import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { WorkspaceSettings } from '../../shared/types';
import { sanitizeLayoutSettings } from '../../shared/layoutSettings';
import { sanitizeHotkeySettings } from './hotkeySettings';

const DEFAULT_SETTINGS: WorkspaceSettings = {
  workspacePath: null,
  lastProjectId: null,
  layout: sanitizeLayoutSettings(undefined),
  hotkey: sanitizeHotkeySettings(undefined)
};

export class AppSettingsStore {
  constructor(private readonly settingsPath: string) {}

  async getSettings(): Promise<WorkspaceSettings> {
    try {
      const rawSettings = JSON.parse(await readFile(this.settingsPath, 'utf-8')) as Partial<WorkspaceSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...rawSettings,
        layout: sanitizeLayoutSettings(rawSettings.layout),
        hotkey: sanitizeHotkeySettings(rawSettings.hotkey)
      };
    } catch {
      await this.writeSettings(DEFAULT_SETTINGS);
      return DEFAULT_SETTINGS;
    }
  }

  async updateSettings(update: Partial<WorkspaceSettings>): Promise<WorkspaceSettings> {
    const currentSettings = await this.getSettings();
    const nextSettings: WorkspaceSettings = {
      ...currentSettings,
      ...update,
      layout: sanitizeLayoutSettings(update.layout ?? currentSettings.layout),
      hotkey: sanitizeHotkeySettings(update.hotkey ?? currentSettings.hotkey)
    };
    await this.writeSettings(nextSettings);
    return nextSettings;
  }

  private async writeSettings(settings: WorkspaceSettings): Promise<void> {
    await mkdir(dirname(this.settingsPath), { recursive: true });
    await writeFile(this.settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf-8');
  }
}
