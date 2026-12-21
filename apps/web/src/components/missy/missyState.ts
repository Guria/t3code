import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** Written by missy's `bin/prepare-configs.py` on every apply; see missy base AGENTS.md. */
export const MISSY_STATE_PATH = "~/.config/mise/.missy-state.json";

const MissyLayer = Schema.Struct({
  name: Schema.String,
  path: Schema.String,
  revision: Schema.NullOr(Schema.String),
});

const MissySlice = Schema.Struct({
  layer: Schema.String,
  folder: Schema.String,
  slice: Schema.String,
  gate: Schema.NullOr(Schema.String),
  group: Schema.NullOr(Schema.String),
  target: Schema.NullOr(Schema.String),
  loaded: Schema.Array(Schema.String),
});
export type MissySlice = typeof MissySlice.Type;

const MissyState = Schema.Struct({
  written: Schema.String,
  envs: Schema.NullOr(Schema.Array(Schema.String)),
  picks: Schema.Array(Schema.String),
  detected: Schema.Array(Schema.String),
  layers: Schema.Array(MissyLayer),
  slices: Schema.Array(MissySlice),
});
export type MissyState = typeof MissyState.Type;

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(MissyState));

export function parseMissyState(contents: string): MissyState | null {
  return Option.getOrNull(decode(contents));
}

export function sliceKey(slice: Pick<MissySlice, "layer" | "folder">): string {
  return `${slice.layer}/${slice.folder}`;
}

export function sliceRoot(state: MissyState, slice: MissySlice): string | null {
  const layerPath = sliceLayerPath(state, slice);
  return layerPath === null ? null : `${layerPath}/dotfiles/${slice.folder}`;
}

export type SliceStatus =
  | { readonly kind: "active" }
  | { readonly kind: "disabled" }
  | { readonly kind: "gate-off"; readonly gate: string }
  | { readonly kind: "not-selected" };

export function sliceStatus(state: MissyState, slice: MissySlice): SliceStatus {
  if (slice.group !== null) return { kind: "active" };
  if (slice.gate === "disabled") return { kind: "disabled" };
  if (slice.gate !== null && !(state.envs ?? []).includes(slice.gate)) {
    return { kind: "gate-off", gate: slice.gate };
  }
  return { kind: "not-selected" };
}

export function sliceLayerPath(state: MissyState, slice: MissySlice): string | null {
  return state.layers.find((layer) => layer.name === slice.layer)?.path ?? null;
}

/** Composer text that hands a slice, and the file open in it, to an agent as context. */
export function sliceThreadPrompt(state: MissyState, slice: MissySlice, file: string | null) {
  const root = sliceRoot(state, slice);
  const status = sliceStatus(state, slice);
  const lines = [
    `Missy slice \`${sliceKey(slice)}\` (layer \`${slice.layer}\`, slice \`${slice.slice}\`).`,
    root === null ? null : `Source: ${root}`,
    file === null || root === null ? null : `File: ${root}/${file}`,
    slice.target === null ? null : `Runtime copy: ${slice.target}`,
    `Gate: ${slice.gate ?? "none"}; status on this machine: ${status.kind}.`,
    slice.loaded.length === 0 ? null : `Loaded mise configs: ${slice.loaded.join(", ")}`,
  ];
  return `${lines.filter((line) => line !== null).join("\n")}\n\n`;
}

// Inventory paths are absolute on the selected server. Missy records targets relative to its home.
export function configPath(path: string) {
  return path.replace(/^.*\/\.config\/mise\/conf\.d\//, "~/.config/mise/conf.d/");
}

export function loadedConfigs(state: MissyState) {
  const configs = new Map<string, { slice: string; file: string } | null>();
  for (const slice of state.slices) {
    if (slice.group === null || slice.target === null) continue;
    for (const file of slice.loaded) {
      const path = configPath(`${slice.target}/${file}`);
      configs.set(path, configs.has(path) ? null : { slice: sliceKey(slice), file });
    }
  }
  return configs;
}

export function sliceFile(slice: MissySlice, files: readonly string[], requested: string | null) {
  if (requested === null) return files.includes("README.md") ? "README.md" : null;
  if (files.includes(requested) || !slice.loaded.includes(requested)) return requested;
  // A loaded config can be the rendered output of a template in the layer.
  const template = `${requested}.tera`;
  return files.includes(template) ? template : null;
}
