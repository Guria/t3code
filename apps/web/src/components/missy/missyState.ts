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
  const layer = state.layers.find((candidate) => candidate.name === slice.layer);
  return layer === undefined ? null : `${layer.path}/dotfiles/${slice.folder}`;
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
