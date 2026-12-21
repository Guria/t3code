import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

/** Written by missy's `mise run missy:inventory`; see missy base AGENTS.md. */
export const MISSY_INVENTORY_PATH = "~/.config/mise/.missy-inventory.json";

const MissyTool = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  requested: Schema.NullOr(Schema.String),
  source: Schema.NullOr(Schema.String),
  installed: Schema.Boolean,
  latest: Schema.NullOr(Schema.String),
  release_url: Schema.NullOr(Schema.String),
  other_versions: Schema.Array(Schema.String),
});
export type MissyTool = typeof MissyTool.Type;

const MissyPackage = Schema.Struct({
  manager: Schema.String,
  package: Schema.String,
  name: Schema.NullOr(Schema.String),
  requested: Schema.NullOr(Schema.String),
  installed_version: Schema.NullOr(Schema.String),
  state: Schema.NullOr(Schema.String),
  desired_state: Schema.NullOr(Schema.String),
});
export type MissyPackage = typeof MissyPackage.Type;

const MissyInventory = Schema.Struct({
  written: Schema.String,
  tools: Schema.NullOr(Schema.Array(MissyTool)),
  packages: Schema.NullOr(Schema.Array(MissyPackage)),
  package_plan: Schema.NullOr(Schema.Array(Schema.String)),
  errors: Schema.Array(Schema.String),
});
export type MissyInventory = typeof MissyInventory.Type;

const decode = Schema.decodeUnknownOption(Schema.fromJsonString(MissyInventory));

export function parseMissyInventory(contents: string): MissyInventory | null {
  return Option.getOrNull(decode(contents));
}

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/**
 * Runs from `~` so a project config in the terminal's directory cannot change which versions
 * mise resolves, then records the result for the dashboard.
 */
export const inventoryCommand = (step?: string) =>
  `cd ~ && ${step === undefined ? "" : `${step} && `}mise run missy:inventory`;

export const upgradeToolsCommand = (names: ReadonlyArray<string>) =>
  inventoryCommand(["mise upgrade", ...names.map(quote)].join(" "));

export const updateMissyCommand = () => inventoryCommand("mise run missy:update");

export const upgradePackagesCommand = () => inventoryCommand("mise bootstrap packages upgrade");

/** What one line of `mise bootstrap packages upgrade --dry-run` means. */
export function planLineKind(line: string): "current" | "skipped" | "change" {
  if (/: (already up to date|all formulae already poured)$/.test(line)) return "current";
  return /: skipped: /.test(line) ? "skipped" : "change";
}
