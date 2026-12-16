import { createTbiClient } from "@boostxyz/tbi-sdk";
import { appConfig } from "@/config";

/**
 * One SDK client for the whole app. The client is frozen, so a module-level
 * singleton is safe. `scope.budget` keeps every list, rewards read, claim-all
 * and claim-history call to campaigns funded by this protocol's budget.
 */
export const tbi = createTbiClient({
  baseUrl: appConfig.tbiApiUrl,
  refId: appConfig.refId,
  scope: { budget: appConfig.budget },
});
