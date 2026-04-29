/**
 * Centralised, validated environment configuration.
 *
 * Import `config` anywhere in server-side code:
 *
 *   import { config } from '@/lib/config'
 *   console.log(config.wablas.token)
 *
 * The module throws at import time if any required variable is absent,
 * so misconfiguration is caught on startup rather than at request time.
 * All reads go through a single validated object — no scattered
 * `process.env.FOO ?? ''` calls across the codebase.
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export type NodeEnv  = 'development' | 'test' | 'production'

export interface WablasConfig {
  /** API authentication token — sent as Bearer in every outbound request. */
  token:      string
  /** HMAC secret used to verify incoming webhook signatures. */
  secretKey:  string
  /** Public URL Wablas POSTs webhook events to. */
  webhookUrl: string
  /** Base URL for the Wablas REST API. */
  apiUrl:     string
}

export interface SupabaseConfig {
  /** Supabase project URL (safe for client-side). */
  url:             string
  /** Anon / public key — enforces RLS (safe for client-side). */
  anonKey:         string
  /** Service-role key — bypasses RLS (server-side only, never expose). */
  serviceRoleKey:  string
}

export interface AppConfig {
  /** Canonical public URL of this application. */
  url:      string
  /** Node environment. */
  nodeEnv:  NodeEnv
  /** Minimum log level emitted by structured loggers. */
  logLevel: LogLevel
  /** True when running in production. */
  isProd:   boolean
  /** True when running in development. */
  isDev:    boolean
  /** True when running under the test runner. */
  isTest:   boolean
}

export interface Config {
  wablas:   WablasConfig
  supabase: SupabaseConfig
  app:      AppConfig
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Read a required environment variable.
 * Throws a descriptive Error if the variable is absent or empty.
 */
function required(name: string, hint?: string): string {
  const value = process.env[name]?.trim()
  if (!value) {
    const suffix = hint ? `\n  Hint: ${hint}` : ''
    throw new Error(
      `[config] Missing required environment variable: ${name}${suffix}\n` +
      `  Copy .env.local.example → .env.local and fill in your values.`
    )
  }
  return value
}

/**
 * Read an optional environment variable, returning `fallback` when absent.
 */
function optional(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback
}

/**
 * Validate and narrow a string to a union type.
 * Throws if `value` is not one of the `allowed` members.
 */
function oneOf<T extends string>(
  name: string,
  value: string,
  allowed: readonly T[]
): T {
  if (allowed.includes(value as T)) return value as T
  throw new Error(
    `[config] Invalid value for ${name}: "${value}". ` +
    `Allowed values: ${allowed.join(', ')}`
  )
}

// ─── Build & validate ─────────────────────────────────────────────────────────

function buildConfig(): Config {
  // Collect all validation errors so the developer sees every missing variable
  // in one startup failure rather than one-at-a-time.
  const errors: string[] = []

  function safeRequired(name: string, hint?: string): string {
    const value = process.env[name]?.trim()
    if (!value) {
      const suffix = hint ? ` (${hint})` : ''
      errors.push(`  • ${name}${suffix}`)
      return ''
    }
    return value
  }

  // ── Wablas ─────────────────────────────────────────────────────────────────
  const wablasToken      = safeRequired('WABLAS_TOKEN',      'find at app.wablas.com → Settings → API Token')
  const wablasSecretKey  = safeRequired('WABLAS_SECRET_KEY', 'find at app.wablas.com → Settings → Secret Key')
  const wablasWebhookUrl = safeRequired('WABLAS_WEBHOOK_URL','public HTTPS URL for Wablas webhook delivery')
  const wablasApiUrl     = optional('WABLAS_API_URL', 'https://console.wablas.com/api')

  // ── Supabase ───────────────────────────────────────────────────────────────
  const supabaseUrl            = safeRequired('NEXT_PUBLIC_SUPABASE_URL',   'find at supabase.com → Project Settings → API')
  const supabaseAnonKey        = safeRequired('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon/public key from Supabase API settings')
  const supabaseServiceRoleKey = safeRequired('SUPABASE_SERVICE_ROLE_KEY',  'service_role key from Supabase API settings — keep secret!')

  // ── App ────────────────────────────────────────────────────────────────────
  const appUrl = safeRequired('NEXT_PUBLIC_APP_URL', 'canonical public URL, e.g. https://your-domain.com')

  // Abort with all errors at once
  if (errors.length > 0) {
    throw new Error(
      `[config] ${errors.length} required environment variable(s) are missing:\n` +
      errors.join('\n') +
      '\n\n  Copy .env.local.example → .env.local and fill in the missing values.'
    )
  }

  // ── Optional / derived ─────────────────────────────────────────────────────
  const rawNodeEnv  = optional('NODE_ENV',  'development')
  const rawLogLevel = optional('LOG_LEVEL', 'info')

  const nodeEnv  = oneOf('NODE_ENV',  rawNodeEnv,  ['development', 'test', 'production'] as const)
  const logLevel = oneOf('LOG_LEVEL', rawLogLevel, ['debug', 'info', 'warn', 'error']    as const)

  return {
    wablas: {
      token:      wablasToken,
      secretKey:  wablasSecretKey,
      webhookUrl: wablasWebhookUrl,
      apiUrl:     wablasApiUrl,
    },
    supabase: {
      url:            supabaseUrl,
      anonKey:        supabaseAnonKey,
      serviceRoleKey: supabaseServiceRoleKey,
    },
    app: {
      url:     appUrl,
      nodeEnv,
      logLevel,
      isProd:  nodeEnv === 'production',
      isDev:   nodeEnv === 'development',
      isTest:  nodeEnv === 'test',
    },
  }
}

// ─── Singleton ────────────────────────────────────────────────────────────────

// Module-level singleton: validated once on first import, reused everywhere.
// In Next.js the module cache persists across requests within a process, so
// this runs exactly once per server lifecycle.
export const config: Config = buildConfig()

// ─── Convenience re-exports ───────────────────────────────────────────────────

/** Wablas section of the config — shorthand for `config.wablas`. */
export const wablasConfig   = config.wablas

/** Supabase section of the config — shorthand for `config.supabase`. */
export const supabaseConfig = config.supabase

/** App section of the config — shorthand for `config.app`. */
export const appConfig      = config.app
