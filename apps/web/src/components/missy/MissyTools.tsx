import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthTerminalOperateScope, type EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT, Var } from "gt-react";
import { ArrowUpCircleIcon, ExternalLinkIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { randomUUID } from "../../lib/utils";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { useThreadRunningTerminalIds } from "../../state/terminalSessions";
import { useAtomCommand } from "../../state/use-atom-command";
import { TerminalViewport } from "../ThreadTerminalDrawer";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import {
  inventoryCommand,
  MISSY_INVENTORY_PATH,
  type MissyInventory,
  parseMissyInventory,
  planLineKind,
  upgradePackagesCommand,
  upgradeToolsCommand,
} from "./missyInventory";

const MISSY_TERMINAL_THREAD_ID = ThreadId.make("missy-dashboard");

export function MissyTools(props: { readonly environmentId: EnvironmentId }) {
  const { environmentId } = props;
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const [command, setCommand] = useState<string | null>(null);
  const inventoryFile = useEnvironmentQuery(
    projectEnvironment.readFile({
      environmentId,
      input: { cwd: "~", relativePath: MISSY_INVENTORY_PATH, allowMissing: true },
    }),
  );
  const inventory =
    inventoryFile.data === null || inventoryFile.data.exists === false
      ? null
      : parseMissyInventory(inventoryFile.data.contents);
  const busy = command !== null || !canOperateTerminal;
  const run = (next: string) => {
    if (readEnvironmentScope(environmentId, AuthTerminalOperateScope)) setCommand(next);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4 text-sm">
        <header className="flex flex-wrap items-center gap-2">
          <h2 className="flex-1 font-medium">
            <T>Tools and packages</T>
          </h2>
          {inventory === null ? null : (
            <span className="text-xs text-muted-foreground">
              <T>
                Checked{" "}
                <time dateTime={inventory.written}>
                  <Var>{new Date(inventory.written).toLocaleString()}</Var>
                </time>
              </T>
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => run(inventoryCommand())}
          >
            <RefreshCwIcon />
            <T>Check for upgrades</T>
          </Button>
        </header>
        {!canOperateTerminal ? (
          <p className="text-muted-foreground">
            <T>This connection cannot control terminals, so it cannot check or upgrade.</T>
          </p>
        ) : null}
        {inventoryFile.error !== null ? (
          <p className="text-destructive-foreground">{inventoryFile.error}</p>
        ) : inventoryFile.data === null ? (
          <p className="text-muted-foreground" role="status">
            <T>Loading the inventory…</T>
          </p>
        ) : inventoryFile.data.exists === false ? (
          <p className="text-muted-foreground">
            <T>
              No inventory yet. Check for upgrades to run <code>mise run missy:inventory</code>.
            </T>
          </p>
        ) : inventory === null ? (
          <p className="text-muted-foreground">
            <T>The inventory has an unknown format. Update missy on this machine.</T>
          </p>
        ) : (
          <InventoryView inventory={inventory} busy={busy} onRun={run} />
        )}
      </div>
      {command === null ? null : (
        <MissyCommandTerminal
          key={command}
          environmentId={environmentId}
          command={command}
          onFinished={inventoryFile.refresh}
          onClose={() => setCommand(null)}
        />
      )}
    </div>
  );
}

function InventoryView(props: {
  readonly inventory: MissyInventory;
  readonly busy: boolean;
  readonly onRun: (command: string) => void;
}) {
  const { inventory, busy, onRun } = props;
  const outdated = (inventory.tools ?? []).filter((tool) => tool.latest !== null);
  const tools = [...outdated, ...(inventory.tools ?? []).filter((tool) => tool.latest === null)];
  const plan = (inventory.package_plan ?? []).filter((line) => planLineKind(line) !== "current");
  const changes = plan.filter((line) => planLineKind(line) === "change");
  return (
    <>
      {inventory.errors.length === 0 ? null : (
        <ul className="flex flex-col gap-1 text-destructive-foreground">
          {inventory.errors.map((error) => (
            <li key={error} className="font-mono text-xs break-all">
              {error}
            </li>
          ))}
        </ul>
      )}
      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-xs font-medium text-muted-foreground">
            <T context="mise-managed command line tools">
              mise tools (<Var>{tools.length}</Var>)
            </T>
          </h3>
          {outdated.length === 0 ? null : (
            <Button
              size="xs"
              disabled={busy}
              onClick={() => onRun(upgradeToolsCommand(outdated.map((tool) => tool.name)))}
            >
              <ArrowUpCircleIcon />
              <T>
                Upgrade <Var>{outdated.length}</Var>
              </T>
            </Button>
          )}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <T context="a tool name">Tool</T>
              </TableHead>
              <TableHead>
                <T context="the installed tool version">Version</T>
              </TableHead>
              <TableHead>
                <T context="the mise config file that asks for a tool">Config</T>
              </TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {tools.map((tool) => (
              <TableRow key={tool.name}>
                <TableCell>
                  <span className="font-mono text-xs break-all">{tool.name}</span>
                </TableCell>
                <TableCell>
                  <span className="inline-flex flex-wrap items-center gap-1.5 font-mono text-xs">
                    {tool.version}
                    {tool.requested === null || tool.requested === "latest" ? null : (
                      <span className="text-muted-foreground">({tool.requested})</span>
                    )}
                    {tool.installed ? null : (
                      <Badge size="sm" variant="warning">
                        <T context="a tool version that is not installed">missing</T>
                      </Badge>
                    )}
                    {tool.latest === null ? null : tool.release_url === null ? (
                      <Badge size="sm" variant="info">
                        → {tool.latest}
                      </Badge>
                    ) : (
                      <a href={tool.release_url} target="_blank" rel="noreferrer">
                        <Badge size="sm" variant="info">
                          → {tool.latest}
                          <ExternalLinkIcon />
                        </Badge>
                      </a>
                    )}
                  </span>
                </TableCell>
                <TableCell>
                  <span className="font-mono text-xs break-all text-muted-foreground">
                    {tool.source?.replace(/^.*\/conf\.d\//, "")}
                  </span>
                </TableCell>
                <TableCell>
                  {tool.latest === null ? null : (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={busy}
                      onClick={() => onRun(upgradeToolsCommand([tool.name]))}
                    >
                      <T context="upgrade one tool">Upgrade</T>
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-xs font-medium text-muted-foreground">
            <T context="packages from mise bootstrap, such as Homebrew formulae">
              Packages (<Var>{inventory.packages?.length ?? 0}</Var>)
            </T>
          </h3>
          <Button
            size="xs"
            variant={changes.length === 0 ? "outline" : "default"}
            disabled={busy}
            onClick={() => onRun(upgradePackagesCommand())}
          >
            <ArrowUpCircleIcon />
            <T>Upgrade packages</T>
          </Button>
        </div>
        {plan.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            <T>Every package is up to date.</T>
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5 rounded-md border p-2 font-mono text-xs">
            <li className="font-sans text-muted-foreground">
              <T>An upgrade would do this:</T>
            </li>
            {plan.map((line) => (
              <li
                key={line}
                className={planLineKind(line) === "skipped" ? "text-muted-foreground" : undefined}
              >
                {line}
              </li>
            ))}
          </ul>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <T context="a package manager such as brew">Manager</T>
              </TableHead>
              <TableHead>
                <T>Package</T>
              </TableHead>
              <TableHead>
                <T context="the installed package version">Installed</T>
              </TableHead>
              <TableHead>
                <T context="whether a package matches its config">State</T>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(inventory.packages ?? []).map((item) => (
              <TableRow key={`${item.manager}:${item.package}`}>
                <TableCell>
                  <span className="text-xs text-muted-foreground">{item.manager}</span>
                </TableCell>
                <TableCell>
                  <span className="font-mono text-xs">{item.name ?? item.package}</span>
                </TableCell>
                <TableCell>
                  <span className="block max-w-48 truncate font-mono text-xs">
                    {item.installed_version}
                  </span>
                </TableCell>
                <TableCell>
                  <Badge size="sm" variant={item.state === "installed" ? "secondary" : "warning"}>
                    {item.state}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </>
  );
}

/** Opens a PTY in the server's home, runs one command in it, and closes it on unmount. */
function MissyCommandTerminal(props: {
  readonly environmentId: EnvironmentId;
  readonly command: string;
  readonly onFinished: () => void;
  readonly onClose: () => void;
}) {
  const { environmentId, command } = props;
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const [advancedTypography] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const openTerminal = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const writeTerminal = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const closeTerminal = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  const [terminalId] = useState(() => `missy-${randomUUID()}`);
  const [state, setState] = useState<"preparing" | "ready" | "failed">("preparing");
  const queueRef = useRef(Promise.resolve());
  const generationRef = useRef(0);
  const running = useThreadRunningTerminalIds({
    environmentId,
    threadId: MISSY_TERMINAL_THREAD_ID,
  }).includes(terminalId);
  const startedRef = useRef(false);
  const handleFinished = useEffectEvent(props.onFinished);
  const cwd = config?.cwd ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the shell stays open after the command, so its subprocess ending is the only signal to reload the inventory
  useEffect(() => {
    if (running) {
      startedRef.current = true;
    } else if (startedRef.current) {
      startedRef.current = false;
      handleFinished();
    }
  }, [running]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the PTY, runs the command in it, and closes it on cleanup
  useEffect(() => {
    if (cwd === null) return;
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    const current = () => generationRef.current === generation;
    queueRef.current = queueRef.current.then(async () => {
      if (!current()) return;
      const input = { threadId: MISSY_TERMINAL_THREAD_ID, terminalId };
      const opened = await openTerminal({ environmentId, input: { ...input, cwd } });
      if (!current()) return;
      if (opened._tag !== "Success") {
        setState("failed");
        return;
      }
      const wrote = await writeTerminal({
        environmentId,
        input: { ...input, data: `${command}\r` },
      });
      if (current()) setState(wrote._tag === "Success" ? "ready" : "failed");
    });
    return () => {
      if (current()) generationRef.current += 1;
      queueRef.current = queueRef.current.then(async () => {
        if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
        await closeTerminal({
          environmentId,
          input: { threadId: MISSY_TERMINAL_THREAD_ID, terminalId, deleteHistory: true },
        });
      });
    };
  }, [closeTerminal, command, cwd, environmentId, openTerminal, terminalId, writeTerminal]);

  return (
    <section data-thread-terminal-drawer className="flex h-72 shrink-0 flex-col border-t">
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        <code className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">{command}</code>
        {state === "failed" ? (
          <span className="text-2xs text-destructive-foreground">
            <T>Could not start the command.</T>
          </span>
        ) : running ? (
          <span className="text-2xs text-muted-foreground" role="status">
            <T>Running…</T>
          </span>
        ) : null}
        <Button size="xs" variant="ghost-muted" onClick={props.onClose}>
          <T>Close</T>
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        {state === "ready" && config !== null ? (
          <TerminalViewport
            threadRef={scopeThreadRef(environmentId, MISSY_TERMINAL_THREAD_ID)}
            threadId={MISSY_TERMINAL_THREAD_ID}
            terminalId={terminalId}
            terminalLabel={gt`missy`}
            cwd={config.cwd}
            advancedTypography={advancedTypography}
            onSessionExited={props.onClose}
            autoFocus
            visible
            keybindings={config.keybindings}
          />
        ) : null}
      </div>
    </section>
  );
}
