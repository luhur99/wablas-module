/**
 * Structured logger with context names, log-level filtering, and dual output
 * modes: colourised human-readable in development, JSON lines in production.
 *
 * Usage:
 *   import { rootLogger } from '@/lib/logger'
 *   const log = rootLogger.child('wablas/send')
 *   log.info('message sent', { phone, wablasId })
 *
 *   // Or create a scoped logger directly:
 *   import { Logger } from '@/lib/logger'
 *   const log = new Logger('my-module')
 */

// ─── Types ────────────────────────────────────────────────────────────────────

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

type LogMeta = Record<string, unknown>

// ─── Level ranking (lower number = more verbose) ──────────────────────────────

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 0,
  info:  1,
  warn:  2,
  error: 3,
}

// ─── ANSI colour codes ────────────────────────────────────────────────────────

const C = {
  reset:   '\x1b[0m',
  dim:     '\x1b[2m',
  bold:    '\x1b[1m',
  debug:   '\x1b[36m',   // cyan
  info:    '\x1b[32m',   // green
  warn:    '\x1b[33m',   // yellow
  error:   '\x1b[31m',   // red
  context: '\x1b[35m',   // magenta
  ts:      '\x1b[90m',   // grey
} as const

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Read LOG_LEVEL from env directly to avoid circular dep with config.ts. */
function resolveMinLevel(): number {
  const raw = (process.env.LOG_LEVEL ?? 'info').toLowerCase() as LogLevel
  return LEVEL_RANK[raw] ?? LEVEL_RANK.info
}

function isProd(): boolean {
  return process.env.NODE_ENV === 'production'
}

// ─── Logger class ─────────────────────────────────────────────────────────────

export class Logger {
  private readonly context: string

  constructor(context: string) {
    this.context = context
  }

  // ── Private formatting ─────────────────────────────────────────────────────

  private shouldLog(level: LogLevel): boolean {
    return LEVEL_RANK[level] >= resolveMinLevel()
  }

  private formatDev(level: LogLevel, message: string, meta?: LogMeta): string {
    const ts       = new Date().toISOString()
    const lvl      = level.toUpperCase().padEnd(5)
    const color    = C[level]
    const metaStr  = meta && Object.keys(meta).length
      ? `\n${C.dim}  ${JSON.stringify(meta, replacer, 2).split('\n').join('\n  ')}${C.reset}`
      : ''
    return (
      `${C.ts}${ts}${C.reset} ` +
      `${C.bold}${color}[${lvl}]${C.reset} ` +
      `${C.context}[${this.context}]${C.reset} ` +
      `${message}${metaStr}`
    )
  }

  private formatProd(level: LogLevel, message: string, meta?: LogMeta): string {
    return JSON.stringify({
      level,
      context: this.context,
      message,
      ...(meta ? { meta } : {}),
      ts: new Date().toISOString(),
    }, replacer)
  }

  private emit(
    level: LogLevel,
    consoleFn: (...args: unknown[]) => void,
    message: string,
    meta?: LogMeta
  ): void {
    if (!this.shouldLog(level)) return
    const line = isProd()
      ? this.formatProd(level, message, meta)
      : this.formatDev(level, message, meta)
    consoleFn(line)
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  debug(message: string, meta?: LogMeta): void {
    this.emit('debug', console.debug, message, meta)
  }

  info(message: string, meta?: LogMeta): void {
    this.emit('info', console.info, message, meta)
  }

  warn(message: string, meta?: LogMeta): void {
    this.emit('warn', console.warn, message, meta)
  }

  error(message: string, meta?: LogMeta): void {
    this.emit('error', console.error, message, meta)
  }

  /**
   * Return a child logger whose context is `this.context:subContext`.
   * Useful for per-request or per-function scoping without creating a
   * top-level logger for every leaf module.
   */
  child(subContext: string): Logger {
    return new Logger(`${this.context}:${subContext}`)
  }
}

// ─── JSON serialiser ──────────────────────────────────────────────────────────

/** Replacer that makes Errors and BigInts serialisable. */
function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Error) {
    return {
      name:    value.name,
      message: value.message,
      stack:   value.stack,
    }
  }
  if (typeof value === 'bigint') return value.toString()
  return value
}

// ─── Singletons ───────────────────────────────────────────────────────────────

/** Root application logger. Scope it with `.child('feature')` at the call site. */
export const rootLogger = new Logger('app')

/** Pre-scoped logger for Wablas API calls. */
export const wablasLogger = new Logger('wablas')

/** Pre-scoped logger for webhook processing. */
export const webhookLogger = new Logger('webhook')

/** Pre-scoped logger for database operations. */
export const dbLogger = new Logger('db')
