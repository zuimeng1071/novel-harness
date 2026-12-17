export interface ProviderPreset {
  id: string;
  name: string;
  /** 连接列表里的短徽标（两个字符以内，不用 emoji）。 */
  badge: string;
  vibe: 'blue' | 'green' | 'violet' | 'orange' | 'purple' | 'teal' | 'gray';
  baseUrl: string;
  /** 新建连接时预置的模型；只是起点，以「获取模型列表」返回为准。 */
  suggestedModels: readonly string[];
  apiKeyOptional: boolean;
  keyPlaceholder: string;
  hint: string;
}

/**
 * 快捷厂商模板（参考 DSH 的预设思路）：只预填 OpenAI 兼容根地址与常用模型名，
 * 不内置任何密钥；模型名可手动增删，也可从网关的 /models 拉取。
 */
export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 官方',
    badge: 'DS',
    vibe: 'blue',
    baseUrl: 'https://api.deepseek.com/v1',
    suggestedModels: ['deepseek-flash', 'deepseek-v4-pro'],
    apiKeyOptional: false,
    keyPlaceholder: 'sk-...',
    hint: '官方 OpenAI 兼容接口。模型名可点「获取模型列表」确认当前可用项。',
  },
  {
    id: 'openai',
    name: 'OpenAI 官方',
    badge: 'OA',
    vibe: 'green',
    baseUrl: 'https://api.openai.com/v1',
    suggestedModels: [],
    apiKeyOptional: false,
    keyPlaceholder: 'sk-...',
    hint: '官方 API；连接后点「获取模型列表」，再添加你想用的模型。',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    badge: 'OR',
    vibe: 'violet',
    baseUrl: 'https://openrouter.ai/api/v1',
    suggestedModels: [],
    apiKeyOptional: false,
    keyPlaceholder: 'sk-or-...',
    hint: '聚合网关；模型名形如 vendor/model。列表较长，可搜索后选择。',
  },
  {
    id: 'opencode',
    name: 'OpenCode Console',
    badge: 'OC',
    vibe: 'teal',
    baseUrl: 'https://opencode.ai/inference/openai/v1',
    suggestedModels: [],
    apiKeyOptional: false,
    keyPlaceholder: 'oc_sk_...',
    hint: 'OpenCode Console 按量付费；聊天与工具步骤自动携带会话亲和头复用缓存。免费模型仅 OpenCode 客户端内可用。',
  },
  {
    id: 'opencode-go',
    name: 'OpenCode Go',
    badge: 'GO',
    vibe: 'violet',
    baseUrl: 'https://opencode.ai/inference/go/openai/v1',
    suggestedModels: [],
    apiKeyOptional: false,
    keyPlaceholder: 'oc_sk_...',
    hint: 'OpenCode Go 订阅；每个请求自动携带 x-opencode-session（Go 要求），保持缓存亲和。',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    badge: 'SF',
    vibe: 'orange',
    baseUrl: 'https://api.siliconflow.cn/v1',
    suggestedModels: [],
    apiKeyOptional: false,
    keyPlaceholder: 'sk-...',
    hint: 'SiliconFlow 的 OpenAI 兼容接口；从模型列表里添加所需模型。',
  },
  {
    id: 'dashscope',
    name: '阿里云百炼',
    badge: 'QW',
    vibe: 'purple',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    suggestedModels: [],
    apiKeyOptional: false,
    keyPlaceholder: 'sk-...',
    hint: '使用百炼 OpenAI 兼容模式地址；不要填 DashScope 原生接口地址。',
  },
  {
    id: 'zhipu',
    name: '智谱 BigModel',
    badge: 'GL',
    vibe: 'blue',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    suggestedModels: [],
    apiKeyOptional: false,
    keyPlaceholder: 'API Key',
    hint: '智谱开放平台的 OpenAI 兼容接口（v4）。',
  },
  {
    id: 'ollama',
    name: 'Ollama 本地',
    badge: 'OL',
    vibe: 'teal',
    baseUrl: 'http://127.0.0.1:11434/v1',
    suggestedModels: [],
    apiKeyOptional: true,
    keyPlaceholder: '本地一般留空',
    hint: '先在电脑上启动 Ollama。Android 真机请把地址改成电脑局域网 IP，或先 adb reverse tcp:11434 tcp:11434。',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio 本地',
    badge: 'LM',
    vibe: 'gray',
    baseUrl: 'http://127.0.0.1:1234/v1',
    suggestedModels: [],
    apiKeyOptional: true,
    keyPlaceholder: '本地一般留空',
    hint: 'LM Studio 启动本地服务后使用；Android 真机请改成电脑局域网 IP 或配置端口转发。',
  },
  {
    id: 'custom',
    name: '自定义网关',
    badge: '自定',
    vibe: 'gray',
    baseUrl: '',
    suggestedModels: [],
    apiKeyOptional: true,
    keyPlaceholder: 'API Key（可选）',
    hint: '任何兼容 /chat/completions 与 /models 的中转/自建网关；也可以直接粘贴完整 /chat/completions 地址。',
  },
];

export const DEFAULT_PROVIDER_PRESET_ID = 'deepseek';

export function getProviderPreset(id: string | undefined | null): ProviderPreset | null {
  if (id === undefined || id === null) return null;
  return PROVIDER_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** 根据 Base URL 猜测厂商模板；猜不到时返回 custom。 */
export function inferProviderPresetId(baseUrl: string): string {
  const normalized = baseUrl.trim().toLowerCase().replace(/\/+$/, '');
  if (normalized === '') return 'custom';
  const matched = PROVIDER_PRESETS.find((preset) => {
    if (preset.id === 'custom' || preset.baseUrl === '') return false;
    const presetUrl = preset.baseUrl.toLowerCase().replace(/\/+$/, '');
    return normalized === presetUrl || normalized.startsWith(`${presetUrl}/`);
  });
  return matched?.id ?? 'custom';
}
