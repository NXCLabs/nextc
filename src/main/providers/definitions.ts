// Provider definitions: everything that differs between providers lives here, so adding one is one entry plus (optionally) a catalog source.
import type { ProviderId, ProviderMeta } from '../../shared/types'

/** Wire-format differences between OpenAI-compatible servers. */
export interface Quirks {
  chatPath?: string
  maxTokensParam?: 'max_tokens' | 'max_completion_tokens'
  /** Ask the server to include token usage in the stream (not every server accepts stream_options). */
  streamUsage?: boolean
  extraHeaders?: Record<string, string>
  /** Mistral rejects tool-call ids that are not exactly 9 alphanumeric characters. */
  toolIdFormat?: 'mistral9'
  /** Strip a prefix such as "models/" that a model list returns but the chat endpoint does not accept. */
  stripModelPrefix?: string
  /** Echo provider-specific tool-call data back unchanged (Gemini thought signatures live in extra_content). */
  passthroughExtra?: boolean
  /** Unknown servers may omit [DONE] / finish_reason; do not treat a clean EOF as an interrupted stream. */
  lenientEnd?: boolean
}
export interface Preset { id: string; name: string; note?: string }
export interface ProviderDef extends ProviderMeta {
  id: ProviderId
  protocol: 'openai' | 'anthropic'
  quirks: Quirks
  oauth?: 'openrouter'
  /** Small, clearly-labelled suggestions used only when the provider's model list cannot be fetched. */
  presets: Preset[]
  /** Shown when the provider answers 401/403. */
  authHint: string
}

const PRESET_NOTE = 'Suggested starting point. Run the connection test to confirm it exists for your account.'

export const PROVIDERS: Record<ProviderId, ProviderDef> = {
  openrouter: {
    id: 'openrouter', label: 'OpenRouter', tagline: 'Access models from multiple providers through one connection.', protocol: 'openai', oauth: 'openrouter', recommended: true,
    tools: true, streaming: true, images: true, needsKey: true, auth: ['oauth', 'api-key'], keyUrl: 'https://openrouter.ai/keys', keyHint: 'Starts with sk-or-',
    defaultBaseUrl: 'https://openrouter.ai/api/v1', editableBaseUrl: false, suggestedModel: 'openrouter/free',
    quirks: { extraHeaders: { 'X-Title': 'NextC' } },
    presets: [{ id: 'openrouter/free', name: 'Free Models Router', note: 'Routes each request to an available free model that supports what the request needs (for example tool calling). Free models are rate limited.' }],
    authHint: 'Reconnect your OpenRouter account in Settings → Providers.',
    notes: ['One connection gives access to models from many providers.', 'Models marked Free cost nothing but are rate limited and their availability changes; other models spend your OpenRouter credits.', 'Connecting creates an API key in your OpenRouter account. You can revoke it any time at openrouter.ai/keys.']
  },
  anthropic: {
    id: 'anthropic', label: 'Anthropic Claude', tagline: 'Claude models with an Anthropic Console API key.', protocol: 'anthropic',
    tools: true, streaming: true, images: true, needsKey: true, auth: ['api-key'], keyUrl: 'https://console.anthropic.com/settings/keys', keyHint: 'Starts with sk-ant-',
    defaultBaseUrl: 'https://api.anthropic.com', editableBaseUrl: false, quirks: {}, presets: [], authHint: 'Check the API key in Settings → Providers.',
    notes: ['A Claude.ai subscription does not include API access; this needs an API key from the Anthropic Console (pay as you go).', 'Native tool use and streaming; prompt-caching markers are sent automatically.']
  },
  openai: {
    id: 'openai', label: 'OpenAI', tagline: 'GPT models with an OpenAI API key.', protocol: 'openai',
    tools: true, streaming: true, images: true, needsKey: true, auth: ['api-key'], keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'Starts with sk-',
    defaultBaseUrl: 'https://api.openai.com/v1', editableBaseUrl: false, quirks: { maxTokensParam: 'max_completion_tokens', streamUsage: true }, presets: [], authHint: 'Check the API key in Settings → Providers.',
    notes: ['A ChatGPT subscription does not include API access; API usage is billed separately.', 'Reasoning models ignore the temperature setting.']
  },
  google: {
    id: 'google', label: 'Google Gemini', tagline: 'Gemini models with a Google AI Studio API key.', protocol: 'openai',
    tools: true, streaming: true, images: true, needsKey: true, auth: ['api-key'], keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'Starts with AIza',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', editableBaseUrl: false, suggestedModel: 'gemini-2.5-flash',
    quirks: { stripModelPrefix: 'models/', passthroughExtra: true },
    presets: [{ id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', note: PRESET_NOTE }],
    authHint: 'Check the API key in Settings → Providers (create one at aistudio.google.com/apikey).',
    notes: ['Uses Google’s OpenAI-compatible endpoint.', 'Google’s account sign-in for the Gemini API needs you to create your own Google Cloud project and OAuth client, so nextC uses an API key instead.', 'Free-tier availability and limits depend on your Google account and region.']
  },
  groq: {
    id: 'groq', label: 'Groq', tagline: 'Very fast open models with a Groq API key.', protocol: 'openai',
    tools: true, streaming: true, images: false, needsKey: true, auth: ['api-key'], keyUrl: 'https://console.groq.com/keys', keyHint: 'Starts with gsk_',
    defaultBaseUrl: 'https://api.groq.com/openai/v1', editableBaseUrl: false, suggestedModel: 'llama-3.3-70b-versatile', quirks: {},
    presets: [{ id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile', note: PRESET_NOTE }], authHint: 'Check the API key in Settings → Providers (create one at console.groq.com/keys).',
    notes: ['Groq offers no third-party sign-in, so an API key is required.', 'Free-tier limits are strict; heavy agent runs may hit them.']
  },
  mistral: {
    id: 'mistral', label: 'Mistral AI', tagline: 'Mistral and Codestral models with a Mistral API key.', protocol: 'openai',
    tools: true, streaming: true, images: false, needsKey: true, auth: ['api-key'], keyUrl: 'https://console.mistral.ai/api-keys', keyHint: '',
    defaultBaseUrl: 'https://api.mistral.ai/v1', editableBaseUrl: false, suggestedModel: 'codestral-latest', quirks: { toolIdFormat: 'mistral9' },
    presets: [{ id: 'codestral-latest', name: 'Codestral (latest)', note: PRESET_NOTE }], authHint: 'Check the API key in Settings → Providers (create one at console.mistral.ai/api-keys).',
    notes: ['Mistral offers no third-party sign-in, so an API key is required.', 'Tool-call ids are converted to the 9-character format Mistral requires.']
  },
  ollama: {
    id: 'ollama', label: 'Ollama', tagline: 'Run models on this computer. No account or key.', protocol: 'openai', local: true,
    tools: true, streaming: true, images: false, needsKey: false, auth: ['none'], defaultBaseUrl: 'http://localhost:11434/v1', editableBaseUrl: true, suggestedModel: 'qwen2.5-coder:7b',
    quirks: { streamUsage: true }, presets: [{ id: 'qwen2.5-coder:7b', name: 'Qwen2.5 Coder 7B', note: 'Install with: ollama pull qwen2.5-coder:7b' }], authHint: '',
    notes: ['Everything stays on your machine.', 'Agent mode needs a model with tool support; small models are noticeably less reliable as agents.']
  },
  'nextc-free': {
  id: 'nextc-free',
  label: 'NextC Free',
  tagline: 'Hosted AI models included with NextC. No account or API key required.',
  protocol: 'openai',
  tools: true,
  streaming: true,
  images: false,
  needsKey: false,
  auth: ['none'],
  defaultBaseUrl: 'https://nextc-free-api.bunjeejumper2.workers.dev/v1',
  editableBaseUrl: false,
  suggestedModel: '@cf/openai/gpt-oss-120b',
  quirks: {},
    presets: [
      {
        id: "@cf/zai-org/glm-4.7-flash",
        name: "GLM 4.7 Flash",
        note: "Included with NextC Free. Subject to fair-use limits."
      },
      {
        id: "@cf/google/gemma-4-26b-a4b-it",
        name: "Gemma 4 26B",
        note: "Included with NextC Free. Subject to fair-use limits."
      },
      {
        id: "@cf/meta/llama-4-scout-17b-16e-instruct",
        name: "Llama 4 Scout",
        note: "Included with NextC Free. Subject to fair-use limits."
      },
      {
        id: "@cf/qwen/qwen3.8-27b",
        name: "Qwen 3.8 27B",
        note: "Included with NextC Free. Subject to fair-use limits."
      },
      {
        id: "@cf/openai/gpt-oss-120b",
        name: "GPT-OSS 120B",
        note: "Included with NextC Free. Subject to fair-use limits."
      }
    ],
  authHint: '',
  notes: [
    'No provider account or API key required.',
    'Hosted inference is provided by NextC and subject to usage limits.',
    'Supports function calling and reasoning.'
  ]
},
  'openai-compatible': {
    id: 'openai-compatible', label: 'Custom Endpoint', tagline: 'Any OpenAI-compatible server (LM Studio, vLLM, llama.cpp, a proxy…).', protocol: 'openai',
    tools: true, streaming: true, images: false, needsKey: false, auth: ['none', 'api-key'], defaultBaseUrl: 'http://localhost:8000/v1', editableBaseUrl: true, quirks: { lenientEnd: true }, presets: [], authHint: 'Check the API key for this endpoint.',
    notes: ['The server must implement /chat/completions. Tool calling and image input depend on the server and model.', 'The API key is optional.']
  }
}
export const PROVIDER_ORDER = Object.keys(PROVIDERS) as ProviderId[]
export const getDef = (id: ProviderId): ProviderDef => PROVIDERS[id]
export function providerMeta(): Record<ProviderId, ProviderMeta> {
  const out = {} as Record<ProviderId, ProviderMeta>
  for (const id of PROVIDER_ORDER) { const { protocol: _p, quirks: _q, oauth: _o, presets: _r, authHint: _a, id: _i, ...meta } = PROVIDERS[id]; out[id] = meta }
  return out
}
/** Ollama's OpenAI-compatible API lives under /v1; accept the bare host too. */
export function normalizeBaseUrl(id: ProviderId, base: string): string {
  const b = (base || PROVIDERS[id].defaultBaseUrl).trim().replace(/\/+$/, '')
  return id === 'ollama' && !/\/v1$/.test(b) ? b + '/v1' : b
}
/** Native (non-OpenAI-path) root, e.g. Ollama's /api/tags lives beside /v1. */
export const hostRoot = (base: string) => base.trim().replace(/\/+$/, '').replace(/\/v1$/, '').replace(/\/v1beta\/openai$/, '')
