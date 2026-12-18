import { pino, type Logger, type LoggerOptions } from "pino";

export type { Logger };

const SEVERITY: Record<string, string> = {
  trace: "DEBUG",
  debug: "DEBUG",
  info: "INFO",
  warn: "WARNING",
  error: "ERROR",
  fatal: "CRITICAL",
};

/** JSON logs compatible with Google Cloud Logging (`severity`, `message`). */
export function createLogger(opts: { service: string; version: string; level: string; pretty?: boolean }): Logger {
  const options: LoggerOptions = {
    level: opts.level,
    messageKey: "message",
    base: { service: opts.service, version: opts.version },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ severity: SEVERITY[label] ?? "DEFAULT", level: label }),
    },
    redact: {
      paths: ["req.headers.authorization", "req.headers.cookie", "authorization", "token", "*.token", "*.password"],
      censor: "[REDACTED]",
    },
  };
  if (opts.pretty) {
    return pino({ ...options, transport: { target: "pino-pretty", options: { messageKey: "message", colorize: true } } });
  }
  return pino(options);
}
