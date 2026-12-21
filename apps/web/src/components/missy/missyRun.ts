import { type EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useKnownTerminalSessions } from "../../state/terminalSessions";

export const MISSY_TERMINAL_THREAD_ID = ThreadId.make("missy-dashboard");

const MissyRunRecord = Schema.NullOr(
  Schema.Struct({ terminalId: Schema.String, command: Schema.String }),
);
const missyRunStorageKey = (environmentId: EnvironmentId) =>
  `t3code:missy-dashboard-run:${environmentId}`;

export interface MissyRun {
  readonly terminalId: string;
  /** Null when another browser started it. */
  readonly command: string | null;
  readonly status: string;
  readonly exitCode: number | null;
}

/** The dashboard's latest command terminal on the server: the one this browser started, else the newest. */
export function useMissyRun(environmentId: EnvironmentId) {
  const sessions = useKnownTerminalSessions({ environmentId, threadId: MISSY_TERMINAL_THREAD_ID });
  const [stored, setStored] = useLocalStorage(
    missyRunStorageKey(environmentId),
    null,
    MissyRunRecord,
  );
  const own =
    stored === null
      ? undefined
      : sessions?.find((session) => session.target.terminalId === stored.terminalId);
  const session =
    (own?.state.status === "running"
      ? own
      : sessions?.find((session) => session.state.status === "running")) ??
    own ??
    sessions?.toSorted((left, right) =>
      (right.state.updatedAt ?? "").localeCompare(left.state.updatedAt ?? ""),
    )[0];
  const run: MissyRun | null =
    session === undefined
      ? null
      : {
          terminalId: session.target.terminalId,
          command: stored?.terminalId === session.target.terminalId ? stored.command : null,
          status: session.state.status,
          exitCode: session.state.summary?.exitCode ?? null,
        };
  return { sessions: sessions ?? [], run, setStored };
}

export function useMissyRunStatus(environmentId: EnvironmentId | null) {
  const sessions = useKnownTerminalSessions({ environmentId, threadId: MISSY_TERMINAL_THREAD_ID });
  return {
    running: sessions?.some((session) => session.state.status === "running") ?? false,
    finished:
      sessions?.find((session) => session.state.status === "exited")?.target.terminalId ?? null,
  };
}
