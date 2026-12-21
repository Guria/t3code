import { createWorkflowStartCommand } from "@t3tools/client-runtime/state/workflow-start";

import { connectionAtomRuntime } from "../connection/runtime";

export const startWorkflowRun = createWorkflowStartCommand(connectionAtomRuntime);
