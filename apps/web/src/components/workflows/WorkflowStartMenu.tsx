import { errorDisplayMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  scheduledWorkflowInput,
  workflowInputDraft,
} from "@t3tools/client-runtime/state/workflow-start";
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { WorkflowSummary } from "@t3tools/contracts/workflow";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT, useMessages, Var } from "gt-react";
import { PlayIcon } from "lucide-react";
import { useId, useRef, useState } from "react";

import { randomUUID } from "../../lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { startWorkflowRun } from "../../state/workflowStart";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Label } from "../ui/label";
import { Menu, MenuItem, MenuItemDetail, MenuItemLabel, MenuPopup, MenuTrigger } from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { stackedThreadToast, toastManager } from "../ui/toast";

const decodeJsonText = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json));

/** Starts a run of one of the environment's workflows: at once on a schedule, else with a payload. */
export function WorkflowStartMenu({
  environmentId,
  onOpenRun,
}: {
  readonly environmentId: EnvironmentId;
  readonly onOpenRun: (runId: string) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const fieldId = useId();
  const live = useEnvironmentQuery(serverEnvironment.workflowsLive({ environmentId, input: {} }));
  const canStart = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const start = useAtomCommand(startWorkflowRun, { label: "workflow start", reportFailure: false });
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [starting, setStarting] = useState(false);
  const [asked, setAsked] = useState<WorkflowSummary | null>(null);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const workflows = live.data?.workflows ?? [];
  if (workflows.length === 0) return null;

  /** Why the run did not start, or null once it did. */
  const run = async (workflow: string, input: string): Promise<string | null> => {
    setStarting(true);
    const result = await start({
      environmentId,
      input: { workflow, input, key: `manual-${randomUUID().slice(0, 13)}` },
    });
    setStarting(false);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return gt`The start was interrupted.`;
      const error = squashAtomCommandFailure(result);
      return errorDisplayMessage(error, m) ?? String(error);
    }
    const { runId } = result.value;
    // The page may be gone by now; then the run is offered instead of taking the person to it.
    if (trigger.current !== null) onOpenRun(runId);
    else {
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: gt`Started ${{ workflow }}`,
          actionProps: { children: gt`Open run`, onClick: () => onOpenRun(runId) },
        }),
      );
    }
    return null;
  };
  const showFailure = (workflow: string, description: string) =>
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt`Could not start ${{ workflow }}`,
        description,
        timeout: 0,
      }),
    );
  const pick = async (workflow: WorkflowSummary) => {
    const input = scheduledWorkflowInput(workflow, new Date().toISOString());
    if (input === null) {
      setDraft(workflowInputDraft(workflow));
      setProblem(null);
      setAsked(workflow);
      return;
    }
    const failure = await run(workflow.name, input);
    if (failure !== null) showFailure(workflow.name, failure);
  };
  const submit = async (workflow: WorkflowSummary) => {
    if (starting) return;
    const input = draft.trim();
    if (Option.isNone(decodeJsonText(input))) return setProblem(gt`This is not valid JSON.`);
    setProblem(null);
    const failure = await run(workflow.name, input);
    if (failure === null) return setAsked(null);
    if (trigger.current === null) showFailure(workflow.name, failure);
    else setProblem(failure);
  };

  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <Button
              ref={trigger}
              size="sm"
              variant="outline"
              disabled={!canStart || starting}
              aria-label={gt`Start a workflow run`}
              title={
                canStart
                  ? gt`Start a workflow run`
                  : gt`This connection cannot control terminals, so it cannot start runs.`
              }
            />
          }
        >
          {starting ? <Spinner /> : <PlayIcon />}
          <span className="hidden sm:inline">
            {starting ? (
              <T context="a workflow run is being started">Starting…</T>
            ) : (
              <T context="button that starts a workflow run">Start</T>
            )}
          </span>
        </MenuTrigger>
        <MenuPopup align="end">
          {workflows.map((workflow) => (
            <MenuItem key={workflow.name} onClick={() => void pick(workflow)}>
              <MenuItemLabel>{workflow.name}</MenuItemLabel>
              {workflow.triggers.length === 0 ? null : (
                <MenuItemDetail>{workflow.triggers.join(", ")}</MenuItemDetail>
              )}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
      <Dialog
        open={asked !== null}
        onOpenChange={(open) => {
          if (!open && !starting) setAsked(null);
        }}
      >
        <DialogPopup className="sm:max-w-lg">
          {asked === null ? null : (
            <form
              className="flex min-h-0 flex-col"
              onSubmit={(event) => {
                event.preventDefault();
                void submit(asked);
              }}
            >
              <DialogHeader>
                <DialogTitle>
                  <T>
                    Start <Var>{asked.name}</Var>
                  </T>
                </DialogTitle>
                <DialogDescription>
                  <T>The workflow's definition says which payload it takes.</T>
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={fieldId}>
                    <T context="the JSON input of a workflow run">Payload (JSON)</T>
                  </Label>
                  <Textarea
                    id={fieldId}
                    rows={6}
                    spellCheck={false}
                    value={draft}
                    aria-invalid={problem !== null}
                    onChange={(event) => {
                      setDraft(event.currentTarget.value);
                      setProblem(null);
                    }}
                  />
                  {problem === null ? null : (
                    <p
                      role="alert"
                      className="text-sm wrap-anywhere whitespace-pre-wrap text-destructive-foreground"
                    >
                      {problem}
                    </p>
                  )}
                </div>
              </DialogPanel>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={starting}
                  onClick={() => setAsked(null)}
                >
                  <T>Cancel</T>
                </Button>
                <Button type="submit" disabled={starting}>
                  {starting ? <Spinner /> : null}
                  <T context="button that starts a workflow run">Start</T>
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogPopup>
      </Dialog>
    </>
  );
}
