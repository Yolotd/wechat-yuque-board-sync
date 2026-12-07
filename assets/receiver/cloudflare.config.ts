import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/worker.mjs" with { type: "cf-worker" };

const name = "__WORKER__";
export default defineConfig({
  worker: {
    name, entrypoint, compatibilityDate: "2026-11-27", compatibilityFlags: ["nodejs_compat"],
    workersDev: true, previewUrls: false,
    observability: { enabled: true, redactQueryString: true,
      logs: { enabled: true, invocationLogs: false }, traces: { enabled: false } },
    exports: { Inbox: exports.durableObject({storage: "sqlite"}) },
    triggers: [triggers.scheduled({ schedule: "*/5 * * * *" })],
    env: {
      INBOX: bindings.durableObject({worker: name, exportName: "Inbox"}),
      ADMIN: bindings.secret(), SYNC: bindings.secret(), SERVICE_KEY: bindings.secret(),
      RECEIVE_PUBLIC: bindings.secret(), BOARD_KEY: bindings.secret()
    }
  }
});
