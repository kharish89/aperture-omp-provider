import { discoverModelsByProviderType } from "@oh-my-pi/pi-coding-agent/config/model-discovery";
import { homedir } from "node:os";
import path from "node:path";
import { configure, loadConfig, makeDiscoveryFetch } from "./lib.js";

function fallbackAgentDir() {
  if (process.env.PI_CODING_AGENT_DIR) return process.env.PI_CODING_AGENT_DIR;
  const profile = process.env.OMP_PROFILE || process.env.PI_PROFILE;
  if (profile && profile !== "default") {
    return path.join(homedir(), ".omp", "profiles", profile, "agent");
  }
  return path.join(homedir(), ".omp", "agent");
}

export default function (pi) {
  pi.setLabel("Aperture provider");
  const agentDir = typeof pi.pi?.getAgentDir === "function"
    ? pi.pi.getAgentDir()
    : fallbackAgentDir();
  const config = loadConfig(agentDir);

  const login = async callbacks => {
    const endpoint = await callbacks.onPrompt({
      message: "Aperture endpoint (root or /v1 URL)",
    });
    const apiKey = ((await callbacks.onPrompt({
      message: "API key (blank for an unauthenticated endpoint)",
      secret: true,
      allowEmpty: true,
    })) ?? "").trim();
    const fixturePath = (await callbacks.onPrompt({
      message: "Optional model metadata fixture JSON path",
      allowEmpty: true,
    })) ?? "";
    const result = await configure({ agentDir, endpoint, fixturePath, apiKey });
    callbacks.onProgress?.(
      `Aperture saved at ${result.configPath}; ${result.modelCount} models discovered. Restart OMP to load it.`,
    );
    return apiKey;
  };

  pi.registerProvider("aperture", {
    ...(config
      ? {
          baseUrl: config.baseUrl,
          apiKey: "N/A",
          api: "openai-completions",
          fetchDynamicModels: async apiKey =>
            discoverModelsByProviderType(
              {
                provider: "aperture",
                api: "openai-completions",
                baseUrl: config.baseUrl,
                discovery: { type: "openai-models-list" },
              },
              {
                fetch: makeDiscoveryFetch(config.modelOverrides),
                getBearerApiKeyResolver: async () => apiKey || undefined,
              },
            ),
        }
      : {}),
    oauth: {
      name: "Aperture",
      login,
    },
  });
}
