import { createFileRoute } from "@tanstack/react-router";

import { MissyPage, type MissySearch } from "../components/missy/MissyPage";

const text = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

export const Route = createFileRoute("/_chat/missy")({
  validateSearch: (raw: Record<string, unknown>): MissySearch => ({
    env: text(raw.env),
    slice: text(raw.slice),
    file: text(raw.file),
    ...(raw.all === true || raw.all === "true" ? { all: true } : {}),
    ...(raw.tools === true || raw.tools === "true" ? { tools: true } : {}),
  }),
  component: MissyPage,
});
