import fs from "node:fs/promises";
import path from "node:path";

import type { PolicyState } from "../domain/types.js";

async function ensureParentDirectory(filePath: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

export class PolicyStateStore {
  public constructor(private readonly filePath: string) {}

  public async read(): Promise<PolicyState | null> {
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      return JSON.parse(raw) as PolicyState;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("ENOENT")) {
        return null;
      }

      return null;
    }
  }

  public async write(state: PolicyState): Promise<void> {
    await ensureParentDirectory(this.filePath);
    await fs.writeFile(this.filePath, JSON.stringify(state, null, 2), "utf8");
  }
}
