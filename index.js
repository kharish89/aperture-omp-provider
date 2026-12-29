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

  if (config) {
    const { baseUrl, modelOverrides } = config;
    pi.registerProvider("aperture", {
      baseUrl,
      apiKey: "N/A",
      api: "openai-completions",
      fetchDynamicModels: async () => discoverModelsByProviderType(
        {
          provider: "aperture",
          api: "openai-completions",
          baseUrl,
          discovery: { type: "openai-models-list" },
        },
        {
          fetch: makeDiscoveryFetch(modelOverrides),
          getBearerApiKeyResolver: async () => undefined,
        },
      ),
    });
  }

  pi.registerCommand("aperture-setup", {
    description: "Prompt for an Aperture endpoint, test Tailscale, and save provider metadata configuration",
    handler: async (args, ctx) => {
      try {
        let endpoint = "";
        let fixturePath = "";
        if (args.trim()) {
          const parts = args.trim().split(/\s+/);
          endpoint = parts[0];
          fixturePath = parts.slice(1).join(" ");
        } else {
          if (!ctx.hasUI) {
            ctx.ui.notify("Run /aperture-setup in interactive mode or use setup.js from a terminal.", "warning");
            return;
          }
          endpoint = await ctx.ui.input("Aperture endpoint (root or /v1 URL)");
          if (endpoint === undefined) return;
          fixturePath = await ctx.ui.input("Optional model metadata fixture JSON path (blank for none)");
          if (fixturePath === undefined) return;
        }

        const result = await configure({ agentDir, endpoint, fixturePath });
        ctx.ui.notify(
          `Aperture saved at ${result.configPath}; ${result.modelCount} models discovered. Restart OMP to load it.`,
          "info",
        );
      } catch (error) {
        ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
      }
    },
  });
}
