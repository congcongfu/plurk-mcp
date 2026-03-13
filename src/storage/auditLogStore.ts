import fs from "node:fs/promises";
import path from "node:path";

import { getLocalDayKey } from "../domain/time.js";
import type { AuditEvent } from "../domain/types.js";

async function ensureDirectory(directory: string): Promise<void> {
  await fs.mkdir(directory, { recursive: true });
}

function isJsonlFile(fileName: string): boolean {
  return fileName.endsWith(".jsonl");
}

export class AuditLogStore {
  public constructor(
    private readonly auditDirectory: string,
    private readonly timeZone: string,
  ) {}

  public getFilePathForDay(dayKey: string): string {
    return path.join(this.auditDirectory, `${dayKey}.jsonl`);
  }

  public async append(event: AuditEvent): Promise<void> {
    await ensureDirectory(this.auditDirectory);
    const dayKey = getLocalDayKey(new Date(event.timestamp), this.timeZone);
    const filePath = this.getFilePathForDay(dayKey);
    await fs.appendFile(filePath, `${JSON.stringify(event)}\n`, "utf8");
  }

  public async readEntriesForDay(dayKey: string): Promise<AuditEvent[]> {
    const filePath = this.getFilePathForDay(dayKey);
    try {
      const raw = await fs.readFile(filePath, "utf8");
      return raw
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as AuditEvent);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("ENOENT")) {
        return [];
      }

      throw error;
    }
  }

  public async listRecent(limit = 50): Promise<AuditEvent[]> {
    try {
      const files = (await fs.readdir(this.auditDirectory))
        .filter(isJsonlFile)
        .sort()
        .reverse();

      const collected: AuditEvent[] = [];
      for (const fileName of files) {
        const raw = await fs.readFile(path.join(this.auditDirectory, fileName), "utf8");
        const entries = raw
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line.length > 0)
          .map((line) => JSON.parse(line) as AuditEvent)
          .reverse();

        collected.push(...entries);
        if (collected.length >= limit) {
          break;
        }
      }

      return collected
        .sort((left, right) => right.timestamp.localeCompare(left.timestamp))
        .slice(0, limit);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("ENOENT")) {
        return [];
      }

      throw error;
    }
  }

  public async listAll(): Promise<AuditEvent[]> {
    try {
      const files = (await fs.readdir(this.auditDirectory)).filter(isJsonlFile).sort();
      const allEntries: AuditEvent[] = [];
      for (const fileName of files) {
        const raw = await fs.readFile(path.join(this.auditDirectory, fileName), "utf8");
        const entries = raw
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line.length > 0)
          .map((line) => JSON.parse(line) as AuditEvent);
        allEntries.push(...entries);
      }

      return allEntries.sort((left, right) => left.timestamp.localeCompare(right.timestamp));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("ENOENT")) {
        return [];
      }

      throw error;
    }
  }
}
