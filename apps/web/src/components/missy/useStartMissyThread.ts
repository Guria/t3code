import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  findProjectByPath,
  inferProjectTitleFromPath,
} from "@t3tools/client-runtime/state/projects";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { msg, useMessages } from "gt-react";
import { useState } from "react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { reportProjectFailure } from "~/hooks/useProjectGroupUpdate";
import { newProjectId } from "~/lib/utils";
import { readProjects, waitForProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { stackedThreadToast, toastManager } from "../ui/toast";

/**
 * Opens a draft in the layer repo's project, adding that project when the environment has none,
 * with `prompt` in the composer.
 */
export function useStartMissyThread() {
  const m = useMessages();
  const newThread = useNewThreadHandler();
  const createProject = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const updateProject = useOrchestrationCommand(projectEnvironment.update, {
    label: "project unarchive",
  });
  const [pending, setPending] = useState(false);

  const projectFor = async (environmentId: EnvironmentId, workspaceRoot: string) => {
    const existing = findProjectByPath(
      readProjects().filter((project) => project.environmentId === environmentId),
      workspaceRoot,
    );
    if (existing !== undefined) {
      if (existing.archivedAt != null) {
        void updateProject({
          environmentId,
          input: { projectId: existing.id, archived: false },
        }).then((result) => reportProjectFailure(m(msg("Failed to unarchive project")), result, m));
      }
      return scopeProjectRef(environmentId, existing.id);
    }
    const projectId = newProjectId();
    const created = await createProject({
      environmentId,
      input: {
        projectId,
        title: inferProjectTitleFromPath(workspaceRoot),
        workspaceRoot,
        createWorkspaceRootIfMissing: false,
        defaultModelSelection: null,
      },
    });
    if (created._tag === "Failure") throw squashAtomCommandFailure(created);
    const ref = scopeProjectRef(environmentId, projectId);
    await waitForProject(ref);
    return ref;
  };

  const start = async (input: {
    readonly environmentId: EnvironmentId;
    readonly workspaceRoot: string;
    readonly prompt: string;
  }) => {
    if (pending) return;
    setPending(true);
    await projectFor(input.environmentId, input.workspaceRoot)
      .then((ref) => newThread(ref, { prompt: input.prompt }))
      .catch((error: unknown) =>
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: m(msg("Could not start a thread")),
            description: thrownErrorMessage(error, m) ?? m(msg("An error occurred.")),
          }),
        ),
      );
    setPending(false);
  };

  return { start, pending };
}
