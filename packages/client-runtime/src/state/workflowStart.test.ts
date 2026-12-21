import { it as effectIt } from "@effect/vitest";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type {
  TerminalAttachStreamEvent,
  TerminalCloseInput,
  TerminalOpenInput,
  TerminalWriteInput,
} from "@t3tools/contracts/terminal";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { expect, it } from "vite-plus/test";

import {
  AVAILABLE_CONNECTION_STATE,
  type PreparedConnection,
  PrimaryConnectionTarget,
} from "../connection/model.ts";
import * as EnvironmentRegistry from "../connection/registry.ts";
import * as EnvironmentSupervisor from "../connection/supervisor.ts";
import type * as RpcSession from "../rpc/session.ts";
import { createWorkflowStartCommand, scheduledWorkflowInput } from "./workflowStart.ts";

const environmentId = EnvironmentId.make("laptop");
const NOW = "2026-12-22T09:00:00.000Z";

it("knows the payload only of a workflow a schedule starts", () => {
  const tick = '{"scheduledAt":"2026-12-22T09:00:00.000Z"}';
  expect(scheduledWorkflowInput({ triggers: ["every 1d"] }, NOW)).toBe(tick);
  expect(scheduledWorkflowInput({ triggers: ["webhook ci", "daily at 09:00"] }, NOW)).toBe(tick);
  expect(scheduledWorkflowInput({ triggers: ["webhook every day"] }, NOW)).toBeNull();
  expect(scheduledWorkflowInput({ triggers: [] }, NOW)).toBeNull();
});

/** A server whose terminal prints `print` between the marks once the command is written. */
const setup = Effect.fnUntraced(function* (options: {
  readonly print: string;
  readonly keybindingsConfigPath?: string;
  readonly ready?: Effect.Effect<void>;
}) {
  const opened: Array<TerminalOpenInput> = [];
  const written: Array<TerminalWriteInput> = [];
  const closed: Array<TerminalCloseInput> = [];
  const typed = yield* Deferred.make<void>();
  const session = {
    initialConfig: Effect.succeed({
      environment: { platform: { os: "darwin", arch: "arm64" } },
      keybindingsConfigPath: options.keybindingsConfigPath ?? "/Users/me/.t3/userdata/keys.json",
    }),
    client: {
      [WS_METHODS.terminalOpen]: (input: TerminalOpenInput) =>
        Effect.sync(() => void opened.push(input)),
      [WS_METHODS.terminalWrite]: (input: TerminalWriteInput) =>
        Effect.sync(() => void written.push(input)).pipe(
          Effect.andThen(Deferred.succeed(typed, undefined)),
        ),
      [WS_METHODS.terminalClose]: (input: TerminalCloseInput) =>
        Effect.sync(() => void closed.push(input)),
      [WS_METHODS.terminalObserve]: (target: { threadId: string; terminalId: string }) => {
        const mark = opened.at(-1)?.env?.T3_START_MARK;
        const output = (data: string): TerminalAttachStreamEvent => ({
          ...target,
          type: "output",
          data,
        });
        // As `sh` does when input reaches it before its prompt.
        if (written.length > 0) {
          return Stream.make({ ...target, type: "exited", exitCode: 0, exitSignal: null } as const);
        }
        return Stream.make(output("$ ")).pipe(
          Stream.concat(
            Stream.fromEffect(
              Deferred.await(typed).pipe(Effect.andThen(options.ready ?? Effect.void)),
            ).pipe(Stream.drain),
          ),
          Stream.concat(
            Stream.make(
              output(`printf '%s' "$T3_START_MARK"\r\n\u001b[?2004l\r${mark}\r\n`),
              output(options.print.slice(0, 12)),
              output(`${options.print.slice(12)}\r\n${mark}\r\nexit\r\n`),
              { ...target, type: "exited", exitCode: 0, exitSignal: null } as const,
            ),
          ),
        );
      },
    },
  } as unknown as RpcSession.RpcSession;
  const supervisor = EnvironmentSupervisor.EnvironmentSupervisor.of({
    target: new PrimaryConnectionTarget({
      environmentId,
      label: "Laptop",
      httpBaseUrl: "https://laptop.example.test",
      wsBaseUrl: "wss://laptop.example.test",
    }),
    state: yield* SubscriptionRef.make(AVAILABLE_CONNECTION_STATE),
    session: yield* SubscriptionRef.make(Option.some(session)),
    prepared: yield* SubscriptionRef.make<Option.Option<PreparedConnection>>(Option.none()),
    connect: Effect.void,
    disconnect: Effect.void,
    retryNow: Effect.void,
  });
  const runtime = Atom.runtime(
    Layer.succeed(
      EnvironmentRegistry.EnvironmentRegistry,
      EnvironmentRegistry.EnvironmentRegistry.of({
        run: (_id: EnvironmentId, effect: Effect.Effect<unknown>) =>
          Effect.provideService(effect, EnvironmentSupervisor.EnvironmentSupervisor, supervisor),
      } as unknown as EnvironmentRegistry.EnvironmentRegistry["Service"]),
    ),
  );
  const command = createWorkflowStartCommand(runtime);
  const registry = AtomRegistry.make();
  yield* Effect.addFinalizer(() => Effect.sync(() => registry.dispose()));
  const start = (input: { workflow: string; input: string; key: string }) =>
    command.run(registry, { environmentId, input });
  return { start, opened, written, closed };
});

const RUN = '{"run":{"runId":"run-1","status":"running"},"steps":[]}';

effectIt.effect("starts the run once the shell prompts, without it parsing a name or payload", () =>
  Effect.gen(function* () {
    const server = yield* setup({ print: RUN });
    const workflow = `it's "$(touch /tmp/x)"; exit`;
    const input = '{"text":"`id` $HOME \'quoted\'"}';
    expect(yield* server.start({ workflow, input, key: "manual-1" })).toEqual({ runId: "run-1" });
    expect(server.opened[0]?.env).toMatchObject({
      T3_START_HOME: "/Users/me/.t3",
      T3_START_WORKFLOW: workflow,
      T3_START_INPUT: input,
      T3_START_KEY: "manual-1",
    });
    expect(server.written).toHaveLength(1);
    expect(server.written[0]?.data).not.toContain("touch");
    expect(server.written[0]?.data).not.toContain("quoted");
    expect(server.closed).toMatchObject([{ terminalId: "manual-1", deleteHistory: true }]);
  }).pipe(Effect.scoped),
);

effectIt.effect("fails with what the CLI says, and closes the terminal", () =>
  Effect.gen(function* () {
    const refused = "The payload does not fit workflow release: Missing key";
    const server = yield* setup({ print: refused });
    const error = yield* Effect.flip(
      server.start({ workflow: "release", input: "{}", key: "manual-1" }),
    );
    expect(error).toMatchObject({ _tag: "WorkflowStartError", message: refused });
    expect(server.closed).toHaveLength(1);
  }).pipe(Effect.scoped),
);

effectIt.effect("does not run the CLI for a server whose home it cannot name", () =>
  Effect.gen(function* () {
    const server = yield* setup({
      print: RUN,
      keybindingsConfigPath: "/Users/me/.t3/dev/keys.json",
    });
    const error = yield* Effect.flip(
      server.start({ workflow: "release", input: "{}", key: "manual-1" }),
    );
    expect(error).toMatchObject({ _tag: "WorkflowStartError" });
    expect(server.opened).toEqual([]);
  }).pipe(Effect.scoped),
);

effectIt.effect("joins a second start of a workflow that is still starting", () =>
  Effect.gen(function* () {
    const ready = yield* Deferred.make<void>();
    const server = yield* setup({ print: RUN, ready: Deferred.await(ready) });
    const start = (key: string) => server.start({ workflow: "release", input: "{}", key });
    const first = yield* start("manual-1").pipe(Effect.forkChild({ startImmediately: true }));
    const second = yield* start("manual-2").pipe(Effect.forkChild({ startImmediately: true }));
    yield* Deferred.succeed(ready, undefined);
    expect(yield* Fiber.join(first)).toEqual({ runId: "run-1" });
    expect(yield* Fiber.join(second)).toEqual({ runId: "run-1" });
    expect(server.opened.map((input) => input.terminalId)).toEqual(["manual-1"]);
  }).pipe(Effect.scoped),
);
