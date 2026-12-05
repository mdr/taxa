import { taxaApi } from "../api/taxa-api.ts"
import { appLogger } from "../telemetry/app-telemetry.ts"
import { StoreService } from "./store-service.ts"

/** The page's one copy of what its person can see. */
export const appStore = new StoreService(taxaApi, appLogger)
