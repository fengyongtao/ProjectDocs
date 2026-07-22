import type { AgentProviderType } from './types';

export interface AgentProviderPreset {
  label: string;
  baseUrl: string;
  model: string;
}

export const AGENT_PROVIDER_PRESETS: Record<AgentProviderType, AgentProviderPreset> = {
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini'
  },
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-chat'
  },
  kimi: {
    label: 'Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'kimi-k2'
  },
  custom: {
    label: '自定义',
    baseUrl: '',
    model: ''
  }
};

export function isAgentProviderType(value: unknown): value is AgentProviderType {
  return value === 'openai' || value === 'deepseek' || value === 'kimi' || value === 'custom';
}
