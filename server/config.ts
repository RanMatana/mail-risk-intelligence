const env = process.env

// In development PORT belongs to the page you open (Vite), and the API sits behind it on API_PORT.
const isDev = process.argv.includes('--dev')

export const config = {
  port: Number((isDev ? env.API_PORT : env.PORT) || 3001),
  dbPath: env.DB_PATH || 'data/mail-risk.db',
  orgDomains: (env.ORG_DOMAINS || 'arcline.com').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
  llm: {
    baseUrl: (env.LLM_BASE_URL || 'http://localhost:11434/v1').replace(/\/$/, ''),
    model: env.LLM_MODEL || 'qwen2.5:7b',
    apiKey: env.LLM_API_KEY || '',
    timeoutMs: Number(env.LLM_TIMEOUT_MS || 90_000),
  },
}

export type LlmConfig = typeof config.llm
