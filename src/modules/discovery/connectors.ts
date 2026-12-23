// Connector contract and registry (DISCOVERY-ENGINE §4). Sources without an implementation are
// listed with an honest status; nothing here fakes a result.

export interface RawItem {
  sourceUrl?: string;
  contentType: "text/plain" | "text/html";
  payload: string;
}

export interface Connector {
  id: string;
  policy: {
    status: "implemented" | "manual_only" | "not_implemented" | "restricted";
    accessMode: "official_api" | "public_web" | "user_provided" | "none";
    automationAllowed: boolean;
    termsReviewedAt?: string;
    notes: string;
  };
  capabilities: { search: boolean; ingestFile: boolean; manualCapture: boolean; fetchPage?: true };
  search?(
    task: { query: string; cityCode: string | null },
    signal: AbortSignal,
  ): AsyncIterable<RawItem>;
}

const unavailable = (
  id: string,
  status: "manual_only" | "not_implemented",
  notes: string,
): Connector => ({
  id,
  policy: { status, accessMode: "none", automationAllowed: false, notes },
  capabilities: { search: true, ingestFile: false, manualCapture: false },
});

export const CONNECTORS: readonly Connector[] = [
  {
    id: "manual-capture",
    policy: {
      status: "implemented",
      accessMode: "user_provided",
      automationAllowed: false,
      notes: "A person pastes a link or text.",
    },
    capabilities: { search: false, ingestFile: false, manualCapture: true },
  },
  {
    id: "file-import",
    policy: {
      status: "implemented",
      accessMode: "user_provided",
      automationAllowed: false,
      notes: "A person uploads a spreadsheet.",
    },
    capabilities: { search: false, ingestFile: true, manualCapture: false },
  },
  {
    id: "company-site",
    policy: {
      status: "implemented",
      accessMode: "public_web",
      automationAllowed: true,
      notes: "A business's own pages; robots.txt is evaluated per site at read time.",
    },
    capabilities: { search: false, ingestFile: false, manualCapture: false, fetchPage: true },
  },
  unavailable("web-search", "not_implemented", "Phase 7 (E7-S4)."),
  unavailable("google-maps", "not_implemented", "Phase 7 (E7-S4)."),
  unavailable("divar", "not_implemented", "Phase 7 spike (E7-S8); manual capture meanwhile."),
  unavailable("telegram", "manual_only", "Platform terms: no automated reading of channels."),
];

export const findConnector = (registry: readonly Connector[], id: string) =>
  registry.find((c) => c.id === id);
export const canSearch = (c: Connector | undefined) =>
  Boolean(c?.search && c.policy.status === "implemented" && c.policy.automationAllowed);
