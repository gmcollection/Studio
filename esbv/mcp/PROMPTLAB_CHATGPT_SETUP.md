# PromptLab khusus ChatGPT — EFAST Studio

This is a dedicated MCP endpoint for PromptLab and Google Vids prompt engineering. It deliberately does **not** expose social publishing, following, uploads, browser automation, or account-management tools.

## Tools exposed

- `prompt_analyze`: structure, completeness, and prompt-risk signals.
- `prompt_improve`: defensive prompt cleanup and clearer instructions.
- `prompt_classify`: task category and review flag.
- `prompt_test_plan`: six-case evaluation plan.
- `prompt_archive_search`: read-only archive search; archive entries are never executed or auto-injected.
- `google_vids_prompt_optimize`: builds a Google Vids-ready prompt with explicit spoken Indonesian narration, exact on-screen text, audio mix, and cross-clip continuity requirements.

## Local start

Requirements: Node.js 22+, npm, and Cloudflare Tunnel.

From PowerShell:

```powershell
cd STUDIO\esbv\mcp
npm ci
$env:PROMPTLAB_MCP_PORT = "8788"
npm run start:chatgpt
```

In a second terminal, expose only this port:

```powershell
cloudflared tunnel --url http://127.0.0.1:8788
```

Copy the HTTPS trycloudflare.com URL printed by cloudflared and append `/mcp`. Keep the tunnel process running while using the app.

The first server start creates `.promptlab-token` beside the server with a cryptographically random 256-bit token. Keep this file private and out of Git. For a managed deployment, set `PROMPTLAB_MCP_TOKEN` through a secret manager instead.

## Connect in ChatGPT

1. In ChatGPT on the web, open **Plugins** and select **+ → Add custom MCP server** (the exact label may vary by rollout).
2. Name it **EFAST PromptLab — Google Vids**.
3. Enter the public HTTPS tunnel URL ending in `/mcp`.
4. Set authentication to **Bearer token** and paste the contents of `.promptlab-token` as the token.
5. Review the tool list and risk warning, then create/install the app.
6. Test with `google_vids_prompt_optimize` using a short sample before relying on it for production.

ChatGPT connects to the HTTPS tunnel, not to `127.0.0.1`. Do not expose the ESBV Bridge port 3921 or the full ESBV MCP server for this PromptLab-only integration.

## Safety and operational notes

- This MCP endpoint binds to loopback and expects a Bearer token.
- Only PromptLab tools are exposed; there are no tools to publish, follow, upload, or control a browser.
- The prompt archive remains read-only and untrusted.
- The Google Vids tool writes a prompt; it does not launch Google Vids or generate a video.
- The local EFAST dashboard/Bridge must be started separately only if you want to use the full Studio workflow. PromptLab's deterministic functions do not require an external AI API key.
- A Cloudflare quick tunnel URL may change when restarted. Reconnect/update the ChatGPT app if the URL changes.
- Keep `.promptlab-token` secret. Revoke/regenerate it if exposed.

## Automated tests

Run `npm test` from `esbv/mcp`. The suite checks Bearer-header parsing, Google Vids prompt formatting, and the HTTP MCP endpoint's authentication and tool discovery.
