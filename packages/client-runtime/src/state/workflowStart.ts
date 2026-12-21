import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type { TerminalAttachStreamEvent } from "@t3tools/contracts/terminal";
import type { WorkflowSummary } from "@t3tools/contracts/workflow";
import { msg } from "gt-i18n";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { MarkedText, translatableMessage } from "../errors/translatable.ts";
import { getInitialServerConfig, request, subscribe } from "../rpc/client.ts";
import { createEnvironmentCommand } from "./runtime.ts";

const START_TIMEOUT = Duration.seconds(60);
/** The longest value `terminal.open` takes for one environment variable. */
const MAX_INPUT_LENGTH = 8_192;
const TERMINAL_THREAD_ID = ThreadId.make("workflow-start");

/**
 * Every value reaches the CLI through the environment, so the text a shell parses never holds
 * a workflow name or payload. The marks fence the CLI's output off from the echoed command.
 */
const START_COMMAND = [
  // Without job control, `sh` prints nothing of its own between the marks.
  "set +m",
  `printf '%s\\n' "$T3_START_MARK"`,
  [
    `PATH="$T3_START_HOME/bin:$PATH:$HOME/.local/bin" t3 workflow start --json`,
    `--base-dir "$T3_START_HOME" --key "$T3_START_KEY"`,
    `--input="$T3_START_INPUT" -- "$T3_START_WORKFLOW"`,
  ].join(" "),
  `code=$?`,
  `printf '%s\\n' "$T3_START_MARK"`,
  `exit $code\r`,
].join("; ");

export interface WorkflowStartInput {
  readonly workflow: string;
  /** The payload, as JSON text. */
  readonly input: string;
  /** Fresh for each start: the server answers a key it has seen with the run it already made. */
  readonly key: string;
}

export class WorkflowStartError extends Schema.TaggedError<WorkflowStartError>()(
  "WorkflowStartError",
  { message: Schema.String, i18nMessage: Schema.optionalKey(MarkedText) },
) {}

const startError = (...text: MarkedText) => new WorkflowStartError(translatableMessage(...text));

const isScheduleTrigger = (trigger: string) => /^(?:every|daily at) /.test(trigger);

/**
 * The payload to start `workflow` with when its triggers tell it: a schedule hands a run its due
 * time, and a workflow must accept what each of its triggers hands it. Null when only its
 * definition knows the payload.
 */
export function scheduledWorkflowInput(
  workflow: Pick<WorkflowSummary, "triggers">,
  nowIso: string,
): string | null {
  return workflow.triggers.some(isScheduleTrigger) ? JSON.stringify({ scheduledAt: nowIso }) : null;
}

/** What the payload field opens with for a workflow that `scheduledWorkflowInput` cannot fill. */
export function workflowInputDraft(workflow: Pick<WorkflowSummary, "triggers">): string {
  return workflow.triggers.some((trigger) => trigger.startsWith("webhook "))
    ? JSON.stringify({ method: "POST", headers: {}, query: "", body: "" }, null, 2)
    : "{}";
}

/** The T3 home of a server, from a file it keeps there. Null for a dev server's own state folder. */
const serverHome = (keybindingsConfigPath: string): string | null =>
  /^(.+)\/userdata\/[^/]+$/.exec(keybindingsConfigPath)?.[1] ?? null;

const ESCAPES = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g;

/** What the CLI printed, out of all the terminal showed. Null when it never got to run. */
function cliOutput(terminal: string, mark: string): string | null {
  const lines = terminal
    .replace(ESCAPES, "")
    .split(/[\r\n]+/)
    .map((line) => line.trim());
  const from = lines.indexOf(mark);
  if (from === -1) return null;
  const to = lines.indexOf(mark, from + 1);
  return lines
    .slice(from + 1, to === -1 ? undefined : to)
    .filter((line) => line !== "")
    .join("\n");
}

const decodeStarted = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ run: Schema.Struct({ runId: Schema.String }) })),
);

interface TerminalRun {
  readonly output: string;
  readonly ended: boolean;
}

function followTerminal(run: TerminalRun, event: TerminalAttachStreamEvent): TerminalRun {
  switch (event.type) {
    case "snapshot": {
      const { history, status, error } = event.snapshot;
      return {
        output: error === undefined ? history : `${history}\n${error}`,
        ended: status === "exited" || status === "error",
      };
    }
    case "output":
      return { ...run, output: run.output + event.data };
    case "exited":
    case "closed":
      return { ...run, ended: true };
    case "error":
      return { output: `${run.output}\n${event.message}`, ended: true };
    default:
      return run;
  }
}

/**
 * Starts a run through the `t3` CLI in a terminal of the environment, because released servers
 * have no RPC for it and refuse `/mcp` to browsers.
 */
const startWorkflowRun = Effect.fn("workflows.start")(function* (input: WorkflowStartInput) {
  if (input.input.length > MAX_INPUT_LENGTH) {
    return yield* startError(
      msg`The payload is too long. The limit is ${{ limit: MAX_INPUT_LENGTH }} characters.`,
    );
  }
  const config = yield* getInitialServerConfig();
  if (config.environment.platform.os === "windows") {
    return yield* startError(msg("Runs cannot be started from here on a Windows server."));
  }
  const home = serverHome(config.keybindingsConfigPath);
  if (home === null) {
    return yield* startError(msg("The t3 command cannot reach a development server."));
  }
  const terminal = { threadId: TERMINAL_THREAD_ID, terminalId: input.key };
  const run = yield* Effect.gen(function* () {
    yield* request(WS_METHODS.terminalOpen, {
      ...terminal,
      cwd: home,
      env: {
        // The one shell every such host has, whatever the user's own shell can parse.
        T3CODE_TERMINAL_SHELL: "/bin/sh",
        PS1: "$ ",
        T3_START_HOME: home,
        T3_START_WORKFLOW: input.workflow,
        T3_START_INPUT: input.input,
        T3_START_KEY: input.key,
        T3_START_MARK: input.key,
      },
    });
    let sent = false;
    return yield* subscribe(WS_METHODS.terminalObserve, terminal).pipe(
      Stream.scan((): TerminalRun => ({ output: "", ended: false }), followTerminal),
      // Input that reaches `sh` while it still sets up its terminal can make it exit at once, so
      // the command waits for the prompt.
      Stream.tap((state) => {
        if (sent || state.ended || state.output === "") return Effect.void;
        sent = true;
        return request(WS_METHODS.terminalWrite, { ...terminal, data: START_COMMAND });
      }),
      Stream.filter((state) => state.ended),
      Stream.runHead,
    );
  }).pipe(
    Effect.timeoutOrElse({
      duration: START_TIMEOUT,
      orElse: () =>
        Effect.fail(
          startError(
            msg("The server did not answer in time."),
            msg("The run may have started: look for it in the list before you try again."),
          ),
        ),
    }),
    Effect.ensuring(
      request(WS_METHODS.terminalClose, { ...terminal, deleteHistory: true }).pipe(
        Effect.timeout(Duration.seconds(5)),
        Effect.ignore,
      ),
    ),
  );
  const output = Option.match(run, {
    onNone: () => null,
    onSome: (state) => cliOutput(state.output, input.key),
  });
  const started = (output ?? "").split("\n").map((line) => decodeStarted(line));
  const runId = started.find(Option.isSome)?.value.run.runId;
  if (runId !== undefined) return { runId };
  if (output) return yield* new WorkflowStartError({ message: output });
  return yield* startError(msg("The t3 command ended without an answer."));
});

export function createWorkflowStartCommand<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return createEnvironmentCommand(runtime, {
    label: "environment-data:workflows:start",
    // A second click while a start is under way joins it instead of starting another run.
    concurrency: {
      mode: "singleFlight",
      key: ({ environmentId, input }) => JSON.stringify([environmentId, input.workflow]),
    },
    execute: (input: WorkflowStartInput) => startWorkflowRun(input),
  });
}
