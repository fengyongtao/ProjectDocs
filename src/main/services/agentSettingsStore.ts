import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { safeStorage } from 'electron';
import { AGENT_PROVIDER_PRESETS, isAgentProviderType } from '../../shared/agentProviders';
import type { AgentProviderType, AgentSettings, UpdateAgentSettingsInput } from '../../shared/types';

const DEFAULT_PROVIDER: AgentProviderType = 'openai';

interface StoredAgentSettings {
  provider: AgentProviderType;
  baseUrl: string;
  model: string;
  encryptedApiKey?: string;
}

export class AgentSettingsStore {
  constructor(private readonly settingsPath: string) {}

  async getSettings(): Promise<AgentSettings> {
    const stored = await this.readSettings();
    return {
      provider: stored.provider,
      baseUrl: stored.baseUrl,
      model: stored.model,
      apiKeyConfigured: Boolean(stored.encryptedApiKey || process.env.PROJECT_DOCS_AI_API_KEY)
    };
  }

  async updateSettings(input: UpdateAgentSettingsInput): Promise<AgentSettings> {
    const current = await this.readSettings();
    const provider = isAgentProviderType(input.provider) ? input.provider : DEFAULT_PROVIDER;
    const baseUrl = sanitizeBaseUrl(input.baseUrl);
    const model = input.model.trim();
    if (!model) {
      throw new Error('模型名称不能为空');
    }

    let encryptedApiKey = input.clearApiKey ? undefined : current.encryptedApiKey;
    const apiKey = input.apiKey?.trim();
    if (apiKey) {
      if (!safeStorage.isEncryptionAvailable()) {
        throw new Error('当前系统无法安全保存 API 密钥');
      }
      encryptedApiKey = safeStorage.encryptString(apiKey).toString('base64');
    }

    await this.writeSettings({ provider, baseUrl, model, encryptedApiKey });
    return this.getSettings();
  }

  async getApiKey(): Promise<string> {
    const environmentApiKey = process.env.PROJECT_DOCS_AI_API_KEY?.trim();
    if (environmentApiKey) {
      return environmentApiKey;
    }

    const stored = await this.readSettings();
    if (!stored.encryptedApiKey) {
      throw new Error('尚未配置大模型 API 密钥，请先在设置中完成配置');
    }
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('当前系统无法解密 API 密钥');
    }

    try {
      return safeStorage.decryptString(Buffer.from(stored.encryptedApiKey, 'base64'));
    } catch {
      throw new Error('API 密钥无法解密，请在设置中重新配置');
    }
  }

  private async readSettings(): Promise<StoredAgentSettings> {
    try {
      const stored = JSON.parse(await readFile(this.settingsPath, 'utf-8')) as Partial<StoredAgentSettings>;
      const provider = isAgentProviderType(stored.provider) ? stored.provider : DEFAULT_PROVIDER;
      const preset = AGENT_PROVIDER_PRESETS[provider];
      return {
        provider,
        baseUrl: sanitizeBaseUrl(stored.baseUrl ?? preset.baseUrl),
        model: stored.model?.trim() || preset.model,
        encryptedApiKey: stored.encryptedApiKey
      };
    } catch {
      const preset = AGENT_PROVIDER_PRESETS[DEFAULT_PROVIDER];
      return { provider: DEFAULT_PROVIDER, baseUrl: preset.baseUrl, model: preset.model };
    }
  }

  private async writeSettings(settings: StoredAgentSettings): Promise<void> {
    await mkdir(dirname(this.settingsPath), { recursive: true });
    await writeFile(this.settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf-8');
  }
}

function sanitizeBaseUrl(value: string): string {
  const normalized = value.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('API 地址格式不正确');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('API 地址只支持 HTTP 或 HTTPS');
  }
  return normalized;
}
