# Aperture OMP Provider

An OMP extension that discovers models from a user-supplied Aperture OpenAI-compatible endpoint and saves provider configuration in the active OMP agent profile. Aperture is available through OMP's built-in `/login aperture` flow.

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
/login aperture
```

Or use the terminal counterpart:

```bash
omp login aperture
```

The login flow prompts for the Aperture endpoint, an optional API key (leave blank for an unauthenticated endpoint), and an optional model metadata fixture. For `.ts.net` endpoints, it checks Tailscale; it also fetches `/v1/models` before saving `aperture-provider.json` in the active agent directory. Restart OMP after setup so the provider and discovered models load.

For an unauthenticated endpoint, leaving the API key blank is expected to produce no stored terminal credential; OMP may say “No credentials were stored.” The endpoint configuration and unauthenticated model discovery still work.

An optional fixture can override context metadata by model ID:

```json
{
  "mistral-5-nano": {
    "contextWindow": 262144,
    "maxTokens": 262144
  }
}
```

## Upgrade or reinstall

For an existing linked checkout, pull the latest `main` branch and restart OMP:

```bash
git pull --ff-only
```

The old `/aperture-setup` command and standalone `setup.js` are removed. Use `/login aperture` or `omp login aperture` instead.

To remove and reinstall cleanly, run these commands from the cloned package directory:

```bash
omp plugin uninstall omp-aperture-provider
omp plugin link "$PWD"
```

Restart OMP after either upgrade path. Updates are delivered through this Git repository; there is no automatic update or notification mechanism, so updates require a manual `git pull`.
