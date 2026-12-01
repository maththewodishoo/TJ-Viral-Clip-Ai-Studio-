import { getProvider, type ProviderConnection } from "./providers";

export interface ModelDiscovery {
  ids: string[];
  free: string[];
  note: string;
}

interface OpenRouterModel {
  id?: string;
  pricing?: { prompt?: string; completion?: string };
}

function baseFor(conn: Pick<ProviderConnection, "providerId" | "baseUrl">): string {
  return (conn.baseUrl?.trim() || getProvider(conn.providerId).baseUrl || "").replace(/\/+$/, "");
}

function isFreePrice(value?: string): boolean {
  if (value === undefined) return false;
  const n = Number(value);
  return Number.isFinite(n) && n === 0;
}

/**
 * Ask the provider which models the key can actually use.
 * Free detection is based on real pricing metadata (OpenRouter) or the
 * provider's own free tier — never on guesswork.
 */
export async function discoverModels(
  conn: Pick<ProviderConnection, "providerId" | "apiKey" | "baseUrl">,
): Promise<ModelDiscovery> {
  const def = getProvider(conn.providerId);
  const base = baseFor(conn);
  if (!base) throw new Error("This provider has no API base URL to query.");
  if (!conn.apiKey?.trim()) throw new Error("Add an API key first — model discovery calls the provider.");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    if (conn.providerId === "gemini") {
      const res = await fetch(`${base}/models?key=${encodeURIComponent(conn.apiKey)}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`Gemini responded ${res.status}.`);
      const data = (await res.json()) as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> };
      const ids = (data.models ?? [])
        .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent"))
        .map((m) => (m.name ?? "").replace(/^models\//, ""))
        .filter(Boolean);
      return {
        ids,
        free: [],
        note: "Gemini has a free tier with request limits; the models API does not label individual models as free.",
      };
    }

    if (conn.providerId === "anthropic") {
      const res = await fetch(`${base}/models`, {
        signal: controller.signal,
        headers: { "x-api-key": conn.apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      });
      if (!res.ok) throw new Error(`Anthropic responded ${res.status}.`);
      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      return {
        ids: (data.data ?? []).map((m) => m.id ?? "").filter(Boolean),
        free: [],
        note: "Anthropic API usage is billed. No free models are labelled by the API.",
      };
    }

    const res = await fetch(`${base}/models`, {
      signal: controller.signal,
      headers: { authorization: `Bearer ${conn.apiKey}` },
    });
    if (!res.ok) throw new Error(`${def.name} responded ${res.status}.`);
    const data = (await res.json()) as { data?: OpenRouterModel[] };
    const models = data.data ?? [];
    const ids = models.map((m) => m.id ?? "").filter(Boolean);
    const free =
      conn.providerId === "openrouter"
        ? models.filter((m) => m.id?.endsWith(":free") || (isFreePrice(m.pricing?.prompt) && isFreePrice(m.pricing?.completion))).map((m) => m.id!)
        : [];
    return {
      ids,
      free,
      note:
        conn.providerId === "openrouter"
          ? "Free models are rate-limited by OpenRouter and availability can change."
          : "This provider does not publish per-model pricing on its models endpoint.",
    };
  } finally {
    clearTimeout(timer);
  }
}
