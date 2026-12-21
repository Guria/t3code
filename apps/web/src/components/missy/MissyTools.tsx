import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT, Var } from "gt-react";
import {
  ArrowUpCircleIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
  TerminalSquareIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";

import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "../../appearanceFonts";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { randomUUID } from "../../lib/utils";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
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
  updateMissyCommand,
  upgradePackagesCommand,
  upgradeToolsCommand,
} from "./missyInventory";
import { MISSY_TERMINAL_THREAD_ID, type MissyRun, useMissyRun } from "./missyRun";
import { configPath, loadedConfigs, type MissyState } from "./missyState";

export function MissyTools(props: {
  readonly environmentId: EnvironmentId;
  readonly state: MissyState;
}) {
  const { environmentId } = props;
  const gt = useGT();
  const canOperateTerminal = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const openTerminal = useAtomCommand(terminalEnvironment.open, { reportFailure: false });
  const writeTerminal = useAtomCommand(terminalEnvironment.write, { reportFailure: false });
  const closeTerminal = useAtomCommand(terminalEnvironment.close, { reportFailure: false });
  const { sessions, run, setStored } = useMissyRun(environmentId);
  const [launching, setLaunching] = useState(false);
  const [launchFailed, setLaunchFailed] = useState(false);
  const [hidden, setHidden] = useState(false);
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
  const running = launching || sessions.some((session) => session.state.status === "running");
  const busy = running || !canOperateTerminal || config === null;
  const finishedRun = run !== null && run.status !== "running" ? run.terminalId : null;
  const refreshInventory = useEffectEvent(inventoryFile.refresh);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the run may end while this view is closed, so the inventory reloads whenever it shows a finished run
  useEffect(() => {
    if (finishedRun !== null) refreshInventory();
  }, [finishedRun]);

  const close = async (terminalId: string) => {
    if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
    await closeTerminal({
      environmentId,
      input: { threadId: MISSY_TERMINAL_THREAD_ID, terminalId, deleteHistory: true },
    });
  };

  // The shell exits with the command, so the server keeps its output and exit code after it ends.
  const start = async (command: string) => {
    if (busy || config === null) return;
    if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
    setLaunching(true);
    setLaunchFailed(false);
    setHidden(false);
    for (const session of sessions) await close(session.target.terminalId);
    const terminalId = `missy-${randomUUID()}`;
    setStored({ terminalId, command });
    const input = { threadId: MISSY_TERMINAL_THREAD_ID, terminalId };
    const opened = await openTerminal({ environmentId, input: { ...input, cwd: config.cwd } });
    const wrote =
      opened._tag === "Success"
        ? await writeTerminal({ environmentId, input: { ...input, data: `${command}; exit\r` } })
        : opened;
    setLaunching(false);
    if (wrote._tag !== "Success") setLaunchFailed(true);
  };

  const stop = async () => {
    if (run !== null) await close(run.terminalId);
    setStored(null);
    setLaunchFailed(false);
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
          {hidden && (run !== null || launchFailed) ? (
            <Button size="sm" variant="ghost" onClick={() => setHidden(false)}>
              <TerminalSquareIcon />
              {running ? <T>Show the running command</T> : <T>Show the last command</T>}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            title={gt`Update Missy and apply its layers on this machine`}
            onClick={() => void start(updateMissyCommand())}
          >
            <ArrowUpCircleIcon />
            <T>Update Missy</T>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => void start(inventoryCommand())}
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
          <InventoryView
            environmentId={environmentId}
            state={props.state}
            inventory={inventory}
            busy={busy}
            onRun={(next) => void start(next)}
          />
        )}
      </div>
      {hidden || (run === null && !launching && !launchFailed) ? null : (
        <MissyCommandTerminal
          environmentId={environmentId}
          run={run}
          launching={launching}
          launchFailed={launchFailed}
          onHide={() => setHidden(true)}
          onStop={() => void stop()}
        />
      )}
    </div>
  );
}

function InventoryView(props: {
  readonly environmentId: EnvironmentId;
  readonly state: MissyState;
  readonly inventory: MissyInventory;
  readonly busy: boolean;
  readonly onRun: (command: string) => void;
}) {
  const { inventory, busy, onRun } = props;
  const configs = loadedConfigs(props.state);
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
                  <ToolConfig
                    environmentId={props.environmentId}
                    configs={configs}
                    source={tool.source}
                  />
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

/** Shows the dashboard's command terminal. The terminal lives on the server, so it keeps running when this unmounts. */
function MissyCommandTerminal(props: {
  readonly environmentId: EnvironmentId;
  readonly run: MissyRun | null;
  readonly launching: boolean;
  readonly launchFailed: boolean;
  readonly onHide: () => void;
  readonly onStop: () => void;
}) {
  const { environmentId, run } = props;
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const [advancedTypography] = useLocalStorage(
    TYPOGRAPHY_ADVANCED_STORAGE_KEY,
    false,
    Schema.Boolean,
  );
  const running = props.launching || run?.status === "running";

  return (
    <section data-thread-terminal-drawer className="flex h-72 shrink-0 flex-col border-t">
      <div className="flex items-center gap-2 border-b px-3 py-1.5">
        <code className="min-w-0 flex-1 truncate text-2xs text-muted-foreground">
          {run?.command ?? gt`Command started from another window`}
        </code>
        {props.launchFailed ? (
          <span className="text-2xs text-destructive-foreground">
            <T>Could not start the command.</T>
          </span>
        ) : running ? (
          <span className="text-2xs text-muted-foreground" role="status">
            <T>Running…</T>
          </span>
        ) : run?.exitCode === 0 ? (
          <span className="text-2xs text-muted-foreground" role="status">
            <T>Finished</T>
          </span>
        ) : run?.exitCode != null ? (
          <span className="text-2xs text-destructive-foreground" role="status">
            <T>
              Failed with exit code <Var>{run.exitCode}</Var>
            </T>
          </span>
        ) : null}
        <Button size="xs" variant="ghost-muted" onClick={props.onHide}>
          <T>Hide</T>
        </Button>
        <Button size="xs" variant="ghost-muted" disabled={props.launching} onClick={props.onStop}>
          {running ? <T>Stop</T> : <T>Close</T>}
        </Button>
      </div>
      <div className="min-h-0 flex-1">
        {run !== null && config !== null ? (
          <TerminalViewport
            key={run.terminalId}
            threadRef={scopeThreadRef(environmentId, MISSY_TERMINAL_THREAD_ID)}
            threadId={MISSY_TERMINAL_THREAD_ID}
            terminalId={run.terminalId}
            terminalLabel={gt`missy`}
            cwd={config.cwd}
            advancedTypography={advancedTypography}
            onSessionExited={noop}
            autoFocus
            visible
            keybindings={config.keybindings}
          />
        ) : null}
      </div>
    </section>
  );
}

const noop = () => {};

function ToolConfig(props: {
  readonly environmentId: EnvironmentId;
  readonly configs: ReturnType<typeof loadedConfigs>;
  readonly source: string | null;
}) {
  if (props.source === null) return null;
  const config = props.configs.get(configPath(props.source));
  const label = props.source.replace(/^.*\/conf\.d\//, "");
  return (
    <span className="font-mono text-xs break-all text-muted-foreground">
      {config ? (
        <Link
          from="/missy"
          to="/missy"
          search={(prev) => ({
            env: props.environmentId,
            ...config,
            ...(prev.all ? { all: true } : {}),
          })}
          className="text-foreground underline decoration-muted-foreground/50 underline-offset-2 hover:decoration-current"
        >
          {label}
        </Link>
      ) : (
        label
      )}
    </span>
  );
}
