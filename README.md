# Aperture OMP Provider

An OMP extension that discovers models from a user-supplied Aperture OpenAI-compatible endpoint and saves provider configuration in the active OMP agent profile.

## Install

Clone or link this package:

```bash
git clone <repository-url>
cd aperture-omp-provider
omp plugin link "$PWD"
```

Restart OMP after linking the extension.

## Configure

Inside OMP, run:

```text
/aperture-setup
```

Or run the standalone setup from a terminal:

```bash
node setup.js
```

The setup prompts for the Aperture endpoint and an optional model metadata fixture. For `.ts.net` endpoints, it checks Tailscale; it also fetches `/v1/models` before saving `aperture-provider.json` in the active agent directory.

An optional fixture can override context metadata by model ID:

```json
{
  "mistral-5-nano": {
    "contextWindow": 262144,
    "maxTokens": 262144
  }
}
```

## Updates

Updates are delivered through this Git repository. After pulling the latest `main` branch, restart OMP so the linked extension reloads:

```bash
git pull --ff-only
```

There is no automatic update or notification mechanism; updates require a manual `git pull`.
