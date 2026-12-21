import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import {
  LayersIcon,
  LoaderIcon,
  MessageSquarePlusIcon,
  PackageIcon,
  RefreshCwIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useEffectEvent } from "react";

import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../../state/environments";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScopeDenied } from "../../state/session";
import { ReadOnlySourcePreview } from "../files/AttachmentFilePreview";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import {
  MISSY_STATE_PATH,
  type MissySlice,
  type MissyState,
  parseMissyState,
  sliceFile,
  sliceKey,
  sliceLayerPath,
  sliceRoot,
  sliceStatus,
  sliceThreadPrompt,
} from "./missyState";
import { useMissyRunStatus } from "./missyRun";
import { MissyTools } from "./MissyTools";
import { useStartMissyThread } from "./useStartMissyThread";

export interface MissySearch {
  readonly env?: string | undefined;
  /** `<layer>/<folder>`, as `sliceKey` builds it. */
  readonly slice?: string | undefined;
  /** A path inside the slice folder. */
  readonly file?: string | undefined;
  readonly all?: boolean;
  /** Shows installed tools and packages instead of a slice. */
  readonly tools?: boolean;
}

export function MissyPage() {
  const search = useSearch({ from: "/_chat/missy" });
  const navigate = useNavigate();
  const gt = useGT();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const connectedIds = useConnectedEnvironmentIds();
  const { environments } = useEnvironments();
  const connected = environments.filter((environment) =>
    connectedIds.includes(environment.environmentId),
  );
  const asked = search.env === undefined ? null : EnvironmentId.make(search.env);
  const environmentId =
    asked !== null
      ? (connected.find((environment) => environment.environmentId === asked)?.environmentId ??
        null)
      : (connected.find((environment) => environment.environmentId === primaryEnvironmentId)
          ?.environmentId ??
        connected[0]?.environmentId ??
        null);
  const go = (next: MissySearch) => void navigate({ to: "/missy", search: next });
  const env = environmentId === null ? {} : { env: environmentId };
  const all = search.all === true ? { all: true } : {};

  const stateFile = useEnvironmentQuery(
    environmentId === null
      ? null
      : projectEnvironment.readFile({
          environmentId,
          input: { cwd: "~", relativePath: MISSY_STATE_PATH, allowMissing: true },
        }),
  );
  const state =
    stateFile.data === null || stateFile.data.exists === false
      ? null
      : parseMissyState(stateFile.data.contents);
  const showTools = search.tools === true;
  const { running: toolsRunning, finished } = useMissyRunStatus(environmentId);
  const refreshState = useEffectEvent(stateFile.refresh);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a command can apply layers on the server even after the tools view closes
  useEffect(() => {
    if (finished !== null) refreshState();
  }, [finished]);
  const selected = showTools
    ? null
    : (state?.slices.find((slice) => sliceKey(slice) === search.slice) ?? null);
  const machine =
    connected.find((environment) => environment.environmentId === environmentId)?.label ?? "";

  return (
    <SidebarInset
      {...workspaceAreaProps("missy", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <WorkspaceBreadcrumb ariaLabel={gt`Missy breadcrumb`} className="flex-1">
            <WorkspaceBreadcrumbItem current={selected === null && !showTools}>
              {selected === null && !showTools ? (
                <h1 className="truncate">
                  <T context="the missy dotfiles manager">Missy</T>
                </h1>
              ) : (
                <button
                  type="button"
                  onClick={() => go({ ...env, ...all })}
                  className="inline-flex min-w-0 max-w-full cursor-pointer items-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <WorkspaceBreadcrumbText>
                    <T context="the missy dotfiles manager">Missy</T>
                  </WorkspaceBreadcrumbText>
                </button>
              )}
            </WorkspaceBreadcrumbItem>
            {showTools ? (
              <>
                <WorkspaceBreadcrumbSeparator>
                  <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
                </WorkspaceBreadcrumbSeparator>
                <WorkspaceBreadcrumbItem current>
                  <h1 className="min-w-0">
                    <WorkspaceBreadcrumbText>
                      <T>Tools and packages</T>
                    </WorkspaceBreadcrumbText>
                  </h1>
                </WorkspaceBreadcrumbItem>
              </>
            ) : null}
            {selected === null ? null : (
              <>
                <WorkspaceBreadcrumbSeparator>
                  <WorkspaceBreadcrumbText>/</WorkspaceBreadcrumbText>
                </WorkspaceBreadcrumbSeparator>
                <WorkspaceBreadcrumbItem current>
                  <h1 className="min-w-0">
                    <WorkspaceBreadcrumbText className="font-mono">
                      {sliceKey(selected)}
                    </WorkspaceBreadcrumbText>
                  </h1>
                </WorkspaceBreadcrumbItem>
              </>
            )}
          </WorkspaceBreadcrumb>
          {connected.length > 1 && environmentId !== null ? (
            <Select
              value={environmentId}
              onValueChange={(value) => {
                if (value !== null)
                  go({ env: value, ...all, ...(showTools ? { tools: true } : {}) });
              }}
            >
              <SelectTrigger
                size="sm"
                className="w-auto max-w-72"
                aria-label={gt({ context: "a T3 Code server to pick" })`Environment`}
              >
                <SelectValue>{machine}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {connected.map((environment) => (
                  <SelectItem key={environment.environmentId} value={environment.environmentId}>
                    {environment.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          ) : null}
          {environmentId === null ? null : (
            <Button
              size="sm"
              variant="outline"
              aria-label={gt`Reload missy state`}
              disabled={stateFile.isPending}
              onClick={stateFile.refresh}
            >
              <RefreshCwIcon />
            </Button>
          )}
        </WorkspacePageHeader>
        {environmentId === null ? (
          <MissyEmpty
            title={gt`No environment connected`}
            description={gt`Connect an environment to see its missy state.`}
          />
        ) : stateFile.error !== null ? (
          <MissyEmpty title={gt`Could not read the missy state`} description={stateFile.error} />
        ) : stateFile.data === null ? (
          <p className="p-6 text-sm text-muted-foreground" role="status">
            <T>Loading the missy state…</T>
          </p>
        ) : stateFile.data.exists === false ? (
          <MissyEmpty
            title={gt`No missy state on ${{ name: machine }}`}
            description={
              <T>
                Run <code>mise run missy:apply</code> there. Each apply writes{" "}
                <code>
                  <Var>{MISSY_STATE_PATH}</Var>
                </code>
                .
              </T>
            }
          />
        ) : state === null ? (
          <MissyEmpty
            title={gt`The missy state has an unknown format`}
            description={
              <T>
                Update missy on <Var>{machine}</Var> and run <code>mise run missy:apply</code>{" "}
                again.
              </T>
            }
          />
        ) : (
          <div className="flex min-h-0 flex-1">
            <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-r">
              <MissySummary state={state} />
              <div className="border-b p-2">
                <button
                  type="button"
                  aria-current={showTools ? "true" : undefined}
                  onClick={() => go({ ...env, ...all, tools: true })}
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    showTools && "bg-accent",
                  )}
                >
                  <PackageIcon className="size-4 text-muted-foreground" />
                  <span className="flex-1">
                    <T>Tools and packages</T>
                  </span>
                  {toolsRunning ? (
                    <LoaderIcon
                      className="size-3.5 animate-spin text-muted-foreground"
                      aria-label={gt`A command is running`}
                    />
                  ) : null}
                </button>
              </div>
              <SliceList
                state={state}
                showAll={search.all === true}
                selectedKey={selected === null ? null : sliceKey(selected)}
                onShowAll={(next) =>
                  go({
                    ...env,
                    ...(search.slice === undefined ? {} : { slice: search.slice }),
                    ...(showTools ? { tools: true } : {}),
                    ...(next ? { all: true } : {}),
                  })
                }
                onSelect={(slice) => go({ ...env, ...all, slice: sliceKey(slice) })}
              />
            </aside>
            <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
              {showTools ? (
                <MissyTools key={environmentId} environmentId={environmentId} state={state} />
              ) : selected === null ? (
                <MissyEmpty
                  title={gt`Pick a slice`}
                  description={gt`Its gate, runtime files and contents show here.`}
                />
              ) : (
                <SliceDetail
                  key={`${environmentId}:${sliceKey(selected)}`}
                  environmentId={environmentId}
                  state={state}
                  slice={selected}
                  file={search.file ?? null}
                  onOpenFile={(file) =>
                    go({ ...env, ...all, slice: sliceKey(selected), ...(file ? { file } : {}) })
                  }
                />
              )}
            </main>
          </div>
        )}
      </div>
    </SidebarInset>
  );
}

function MissyEmpty(props: { readonly title: string; readonly description: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LayersIcon />
          </EmptyMedia>
          <EmptyTitle>{props.title}</EmptyTitle>
          <EmptyDescription>{props.description}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  );
}

function MissySummary({ state }: { readonly state: MissyState }) {
  const written = new Date(state.written);
  return (
    <section className="flex flex-col gap-3 border-b p-4 text-sm">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xs font-medium text-muted-foreground">
          <T context="missy environments resolved on this machine">Envs</T>
        </h2>
        {state.envs === null ? (
          <p className="text-muted-foreground">
            <T>mise did not report the envs at the last apply.</T>
          </p>
        ) : (
          <div className="flex flex-wrap gap-1">
            {state.envs.map((name) => (
              <Badge key={name} variant={state.picks.includes(name) ? "info" : "outline"}>
                {name}
              </Badge>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          <T>Blue envs are picked with missy:envs; the others are detected.</T>
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xs font-medium text-muted-foreground">
          <T context="missy layer repositories">Layers</T>
        </h2>
        <ul className="flex flex-col gap-0.5">
          {state.layers.map((layer) => (
            <li key={layer.name} className="flex items-baseline gap-2">
              <span>{layer.name}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {layer.revision?.slice(0, 8)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-muted-foreground">
        <T>
          State from the last apply,{" "}
          <time dateTime={state.written}>
            <Var>{written.toLocaleString()}</Var>
          </time>
          .
        </T>
      </p>
    </section>
  );
}

function SliceList(props: {
  readonly state: MissyState;
  readonly showAll: boolean;
  readonly selectedKey: string | null;
  readonly onShowAll: (showAll: boolean) => void;
  readonly onSelect: (slice: MissySlice) => void;
}) {
  const gt = useGT();
  const shown = props.showAll
    ? props.state.slices
    : props.state.slices.filter((slice) => slice.group !== null);
  const activeCount = props.state.slices.filter((slice) => slice.group !== null).length;
  return (
    <section className="flex flex-col gap-3 p-4">
      <ToggleGroup
        aria-label={gt`Which slices to show`}
        size="sm"
        value={[props.showAll ? "all" : "active"]}
        onValueChange={(next) => {
          if (next[0] === "all" || next[0] === "active") props.onShowAll(next[0] === "all");
        }}
      >
        <Toggle value="active">
          <T context="missy slices applied on this machine">
            Active (<Var>{activeCount}</Var>)
          </T>
        </Toggle>
        <Toggle value="all">
          <T context="every missy slice in the layers">
            All (<Var>{props.state.slices.length}</Var>)
          </T>
        </Toggle>
      </ToggleGroup>
      {props.state.layers.map((layer) => {
        const slices = shown.filter((slice) => slice.layer === layer.name);
        if (slices.length === 0) return null;
        return (
          <div key={layer.name} className="flex flex-col gap-0.5">
            <h3 className="px-2 text-xs font-medium text-muted-foreground">{layer.name}</h3>
            <ul className="flex flex-col">
              {slices.map((slice) => {
                const key = sliceKey(slice);
                const active = slice.group !== null;
                return (
                  <li key={key}>
                    <button
                      type="button"
                      aria-current={key === props.selectedKey ? "true" : undefined}
                      onClick={() => props.onSelect(slice)}
                      className={cn(
                        "flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                        key === props.selectedKey && "bg-accent",
                        !active && "text-muted-foreground",
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          active ? "bg-success" : "bg-muted-foreground/40",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">{slice.slice}</span>
                      {slice.gate === null ? null : (
                        <Badge size="sm" variant="outline">
                          {slice.gate}
                        </Badge>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

function SliceDetail(props: {
  readonly environmentId: EnvironmentId;
  readonly state: MissyState;
  readonly slice: MissySlice;
  readonly file: string | null;
  readonly onOpenFile: (file: string | null) => void;
}) {
  const { slice } = props;
  const gt = useGT();
  const root = sliceRoot(props.state, slice);
  const layerPath = sliceLayerPath(props.state, slice);
  const thread = useStartMissyThread();
  const threadDenied = useEnvironmentScopeDenied(
    props.environmentId,
    AuthOrchestrationOperateScope,
  );
  const status = sliceStatus(props.state, slice);
  const entries = useEnvironmentQuery(
    root === null
      ? null
      : projectEnvironment.listEntries({
          environmentId: props.environmentId,
          input: { cwd: root },
        }),
  );
  const files = (entries.data?.entries ?? [])
    .filter((entry) => entry.kind === "file")
    .map((entry) => entry.path)
    .toSorted();
  const file = sliceFile(slice, files, props.file);
  const contents = useEnvironmentQuery(
    root === null || file === null
      ? null
      : projectEnvironment.readFile({
          environmentId: props.environmentId,
          input: { cwd: root, relativePath: file },
        }),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section className="flex items-start gap-3 border-b p-4 text-sm">
        <dl className="grid min-w-0 flex-1 grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-muted-foreground">
            <T>Status</T>
          </dt>
          <dd>
            {status.kind === "active" ? (
              <Badge variant="success">
                <T context="a missy slice applied on this machine">Active</T>
              </Badge>
            ) : status.kind === "disabled" ? (
              <Badge variant="warning">
                <T context="a missy slice turned off in every machine">Disabled</T>
              </Badge>
            ) : status.kind === "gate-off" ? (
              <span className="text-muted-foreground">
                <T>
                  Not applied: env{" "}
                  <code>
                    <Var>{status.gate}</Var>
                  </code>{" "}
                  is not active here.
                </T>
              </span>
            ) : (
              <span className="text-muted-foreground">
                <T>Not applied: no catalog selected its group.</T>
              </span>
            )}
          </dd>
          <dt className="text-muted-foreground">
            <T context="the missy env that selects a slice">Gate</T>
          </dt>
          <dd className="font-mono">
            {slice.gate ?? <T context="a missy slice without a gate">none (every machine)</T>}
          </dd>
          {slice.group === null ? null : (
            <>
              <dt className="text-muted-foreground">
                <T context="a mise dotfile group">Group</T>
              </dt>
              <dd className="font-mono">{slice.group}</dd>
            </>
          )}
          {slice.target === null ? null : (
            <>
              <dt className="text-muted-foreground">
                <T context="where missy copies a slice">Runtime</T>
              </dt>
              <dd className="font-mono break-all">{slice.target}</dd>
            </>
          )}
          {slice.loaded.length === 0 ? null : (
            <>
              <dt className="text-muted-foreground">
                <T context="mise config files loaded from a slice">Loaded</T>
              </dt>
              <dd className="flex flex-wrap gap-1">
                {slice.loaded.map((name) => (
                  <Badge key={name} variant="secondary">
                    {name}
                  </Badge>
                ))}
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">
            <T context="a missy slice's source folder">Source</T>
          </dt>
          <dd className="font-mono break-all">
            {root ?? <T context="a folder path missy did not record">unknown</T>}
          </dd>
        </dl>
        {layerPath === null || threadDenied ? null : (
          <Button
            size="sm"
            variant="outline"
            disabled={thread.pending || entries.isPending}
            title={gt`Open a new thread in the ${{ layer: slice.layer }} layer with this slice as context`}
            onClick={() =>
              void thread.start({
                environmentId: props.environmentId,
                workspaceRoot: layerPath,
                prompt: sliceThreadPrompt(props.state, slice, file),
              })
            }
          >
            <MessageSquarePlusIcon />
            <T context="button, opens a new chat thread about the selected missy slice">
              Start thread
            </T>
          </Button>
        )}
      </section>
      <div className="flex min-h-0 flex-1">
        <nav className="w-64 shrink-0 overflow-y-auto border-r p-2">
          {entries.error !== null ? (
            <p className="p-2 text-sm text-destructive-foreground">{entries.error}</p>
          ) : (
            <ul className="flex flex-col">
              {files.map((path) => (
                <li key={path}>
                  <button
                    type="button"
                    aria-current={path === file ? "true" : undefined}
                    onClick={() => props.onOpenFile(path)}
                    className={cn(
                      "w-full cursor-pointer truncate rounded-md px-2 py-1 text-left font-mono text-xs hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      path === file && "bg-accent",
                    )}
                  >
                    {path}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
          {file === null ? (
            <p className="p-4 text-sm text-muted-foreground">
              <T>Pick a file to see its contents.</T>
            </p>
          ) : contents.error !== null ? (
            <p className="p-4 text-sm text-destructive-foreground">{contents.error}</p>
          ) : contents.data === null ? null : (
            <ReadOnlySourcePreview name={file} text={contents.data.contents} />
          )}
        </div>
      </div>
    </div>
  );
}
