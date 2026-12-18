import fs from "fs";
import path from "path";

type LogLevel = "INFO" | "WARN" | "ERROR";

const LOG_DIR = path.join(process.cwd(), "logs");
const LOG_FILE = path.join(LOG_DIR, "game.log");
const TMP_LOG_FILE = path.join("/tmp", "pitch-dominion-game.log");

function safeAppend(filePath: string, line: string) {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, line, "utf8");
  } catch {
    // ignore file write failures (e.g. read-only filesystem)
  }
}

function formatLine(level: LogLevel, event: string, meta?: unknown): string {
  const timestamp = new Date().toISOString();
  let metaStr = "";
  if (meta !== undefined) {
    try {
      if (meta instanceof Error) {
        metaStr = ` | ${meta.name}: ${meta.message}${meta.stack ? `\n${meta.stack}` : ""}`;
      } else {
        metaStr = ` | ${typeof meta === "string" ? meta : JSON.stringify(meta)}`;
      }
    } catch {
      metaStr = " | [unserializable meta]";
    }
  }
  return `[${timestamp}] [${level}] ${event}${metaStr}\n`;
}

function write(level: LogLevel, event: string, meta?: unknown) {
  const line = formatLine(level, event, meta);
  const consoleFn = level === "ERROR" ? console.error : level === "WARN" ? console.warn : console.log;
  consoleFn(line.trimEnd());
  safeAppend(LOG_FILE, line);
  safeAppend(TMP_LOG_FILE, line);
}

export const logger = {
  info(event: string, meta?: unknown) {
    write("INFO", event, meta);
  },
  warn(event: string, meta?: unknown) {
    write("WARN", event, meta);
  },
  error(event: string, meta?: unknown) {
    write("ERROR", event, meta);
  },
  getLogPaths() {
    return { LOG_FILE, TMP_LOG_FILE };
  },
};
