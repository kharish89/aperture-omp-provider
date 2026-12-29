import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

const CONFIG_FILENAME = "aperture-provider.json";
const PROBE_TIMEOUT_MS = 10_000;

export function normalizeEndpoint(input) {
  const raw = String(input ?? "").trim();
  if (!raw) throw new Error("An Aperture endpoint is required.");

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error(`Invalid Aperture endpoint: ${raw}`);
  }

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Aperture endpoint must use HTTP or HTTPS.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("Aperture endpoint must not contain credentials, a query, or a fragment.");
  }

  let pathname = url.pathname.replace(/\/+$/, "");
  if (pathname.endsWith("/models")) pathname = pathname.slice(0, -"/models".length);
  if (!pathname.endsWith("/v1")) pathname = `${pathname}/v1`;
  url.pathname = pathname;
  return url.toString().replace(/\/$/, "");
}

function positiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
  return value;
}

export function normalizeOverrides(input) {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Model metadata overrides must be a JSON object keyed by model ID.");
  }

  const normalized = {};
  for (const [modelId, value] of Object.entries(input)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`Override for ${modelId} must be an object.`);
    }
    const contextWindow = value.contextWindow ?? value.context_window ?? value.context_window_tokens;
    const maxTokens = value.maxTokens ?? value.max_output_tokens;
    if (contextWindow === undefined && maxTokens === undefined) {
      throw new Error(`Override for ${modelId} needs contextWindow and/or maxTokens.`);
    }
    const result = {};
    if (contextWindow !== undefined) {
      result.contextWindow = positiveInteger(contextWindow, `${modelId} contextWindow`);
    }
    if (maxTokens !== undefined) {
      result.maxTokens = positiveInteger(maxTokens, `${modelId} maxTokens`);
    }
    normalized[modelId] = result;
  }
  return normalized;
}

export function configPath(agentDir) {
  return path.join(agentDir, CONFIG_FILENAME);
}

export function loadConfig(agentDir) {
  const file = configPath(agentDir);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(`Could not read Aperture config ${file}: ${error.message}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Aperture config ${file} must contain a JSON object.`);
  }
  return {
    baseUrl: normalizeEndpoint(parsed.baseUrl),
    modelOverrides: normalizeOverrides(parsed.modelOverrides),
  };
}

export function saveConfig(agentDir, config) {
  const file = configPath(agentDir);
  const normalized = {
    baseUrl: normalizeEndpoint(config.baseUrl),
    modelOverrides: normalizeOverrides(config.modelOverrides),
  };
  mkdirSync(agentDir, { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, file);
  } catch (error) {
    try {
      unlinkSync(temporary);
    } catch {
      // The temporary file may not have been created.
    }
    throw error;
  }
  return file;
}

export function normalizeDiscoveryPayload(payload, overrides = {}) {
  if (!payload || !Array.isArray(payload.data)) return payload;
  const data = payload.data.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return row;
    const override = overrides[row.id];
    let next = row;
    if (typeof row.context_window_tokens === "number" && row.context_window === undefined) {
      next = { ...row, context_window: row.context_window_tokens };
    }
    if (override) {
      next = { ...next };
      if (override.contextWindow !== undefined) next.context_window = override.contextWindow;
      if (override.maxTokens !== undefined) next.max_output_tokens = override.maxTokens;
    }
    return next;
  });
  return { ...payload, data };
}

export function makeDiscoveryFetch(overrides = {}) {
  return async (input, init) => {
    const response = await fetch(input, init);
    const url = typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input?.url;
    if (!response.ok || !url) return response;

    let pathname;
    try {
      pathname = new URL(url).pathname;
    } catch {
      return response;
    }
    if (!pathname.endsWith("/models")) return response;

    const payload = await response.json();
    const normalized = normalizeDiscoveryPayload(payload, overrides);
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    return new Response(JSON.stringify(normalized), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };
}

export async function probeEndpoint(baseUrl, apiKey = "") {
  let response;
  try {
    response = await fetch(`${baseUrl}/models`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
    });
  } catch (error) {
    throw new Error(`Could not reach ${baseUrl}/models: ${error.message}`);
  }
  if (!response.ok) throw new Error(`Aperture model discovery returned HTTP ${response.status}.`);

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Aperture model discovery did not return valid JSON.");
  }
  if (!payload || !Array.isArray(payload.data)) {
    throw new Error("Aperture model discovery response did not contain a data array.");
  }
  const normalized = normalizeDiscoveryPayload(payload);
  return {
    modelCount: payload.data.length,
    contextCount: normalized.data.filter(row => row && typeof row.context_window === "number").length,
  };
}

export function checkTailnet(baseUrl) {
  let hostname;
  try {
    hostname = new URL(baseUrl).hostname;
  } catch {
    return { applicable: false, ok: false, message: "Invalid endpoint hostname." };
  }
  if (!hostname.endsWith(".ts.net")) {
    return { applicable: false, ok: true, message: "Endpoint is not a Tailscale hostname." };
  }

  let status;
  try {
    const output = execFileSync("tailscale", ["status", "--json"], {
      encoding: "utf8",
      timeout: PROBE_TIMEOUT_MS,
      stdio: ["ignore", "pipe", "pipe"],
    });
    status = JSON.parse(output);
  } catch (error) {
    const detail = error.stderr?.toString().trim() || error.message;
    return { applicable: true, ok: false, message: `tailscale status --json failed: ${detail}` };
  }

  const running = status.BackendState === "Running";
  return {
    applicable: true,
    ok: running,
    message: running ? "Tailscale backend is running." : "Tailscale backend is not running.",
  };
}

export async function configure({ agentDir, endpoint, fixturePath = "", apiKey = "" }) {
  const baseUrl = normalizeEndpoint(endpoint);
  let modelOverrides = {};
  if (fixturePath) {
    let fixture;
    try {
      fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
    } catch (error) {
      throw new Error(`Could not read model metadata fixture ${fixturePath}: ${error.message}`);
    }
    modelOverrides = normalizeOverrides(fixture.modelOverrides ?? fixture);
  }

  const tailnet = checkTailnet(baseUrl);
  if (tailnet.applicable && !tailnet.ok) {
    throw new Error(`Tailnet check failed: ${tailnet.message}`);
  }
  const discovery = await probeEndpoint(baseUrl, apiKey);
  const config = { baseUrl, modelOverrides };
  const file = saveConfig(agentDir, config);
  return { ...discovery, tailnet: tailnet.message, configPath: file };
}
