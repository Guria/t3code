import { useAtomValue } from "@effect/atom-react";
import {
  collectLimitAccounts,
  type LimitAccount,
  recordUsageReadings,
  usageForecast,
  type UsageReadings,
} from "@t3tools/shared/usageLimits";
import * as Schema from "effect/Schema";
import { useEffect } from "react";

import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "./hooks/useLocalStorage";
import { environmentPresentations } from "./state/presentation";

const STORAGE_KEY = "t3code:usage-readings:v1";
const NO_READINGS: UsageReadings = {};
const StoredReadings = Schema.Record(
  Schema.String,
  Schema.Array(
    Schema.Struct({ at: Schema.Number, usedPercent: Schema.Number, resetsAt: Schema.Number }),
  ),
);

/** Runs app-wide, since a forecast needs readings from before the Usage page opened. */
export function UsageReadingsRecorder() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persists limit readings pushed by the servers to local storage
  useEffect(() => {
    // Read per environment, so an account keeps its key whichever environments the page shows.
    const accounts = [...presentations].flatMap((entry) => collectLimitAccounts(new Map([entry])));
    const stored = readLocalStorageValue(STORAGE_KEY, NO_READINGS, StoredReadings);
    const next = recordUsageReadings(stored, accounts, Date.now());
    if (next !== stored) writeLocalStorageValue(STORAGE_KEY, next, NO_READINGS, StoredReadings);
  }, [presentations]);
  return null;
}

export function useUsageForecast(
  account: LimitAccount | undefined,
  window: LimitAccount["limits"]["windows"][number] | undefined,
  now: number,
) {
  const [readings] = useLocalStorage(STORAGE_KEY, NO_READINGS, StoredReadings);
  return account && window ? usageForecast(account, window, readings, now) : null;
}
