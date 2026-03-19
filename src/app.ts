import { loadConfig, type AppConfig } from "./config/appConfig.js";
import { PlurkClient } from "./integrations/plurk/client.js";
import { AuditLogStore } from "./storage/auditLogStore.js";
import { PolicyStateStore } from "./storage/policyStateStore.js";
import { rebuildPolicyStateFromAudit } from "./services/policyRecovery.js";
import { PolicyService } from "./services/policyService.js";
import { PlurkApplication } from "./services/plurkApplication.js";

export interface RuntimeContext {
  readonly config: AppConfig;
  readonly auditLogStore: AuditLogStore;
  readonly policyStateStore: PolicyStateStore;
  readonly policyService: PolicyService;
  readonly application: PlurkApplication;
}

export async function createRuntimeContext(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
): Promise<RuntimeContext> {
  const config = loadConfig(env, cwd);
  const auditLogStore = new AuditLogStore(config.auditDirectory, config.timeZone);
  const policyStateStore = new PolicyStateStore(config.policyStatePath);

  const policyService = await PolicyService.create(
    config,
    policyStateStore,
    () => rebuildPolicyStateFromAudit(auditLogStore, config),
  );

  const application = new PlurkApplication(
    config,
    auditLogStore,
    policyService,
    (credentials) =>
      new PlurkClient({
        consumerKey: credentials.appKey,
        consumerSecret: credentials.appSecret,
        accessToken: credentials.accessToken,
        accessTokenSecret: credentials.accessTokenSecret,
      }),
  );

  return {
    config,
    auditLogStore,
    policyStateStore,
    policyService,
    application,
  };
}
