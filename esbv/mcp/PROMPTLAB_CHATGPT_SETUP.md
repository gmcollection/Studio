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
cd EFAST-Studio\esbv\mcp
npm ci
$env:PROMPTLAB_MCP_PORT = "8788"
$env:PROMPTLAB_PUBLIC_URL = "https://YOUR-QUICK-TUNNEL.trycloudflare.com"
npm run start:chatgpt
```

In a second terminal, expose only this port:

```powershell
cloudflared tunnel --url http://127.0.0.1:8788
```

Copy the HTTPS trycloudflare.com URL printed by cloudflared. Set that exact origin (without `/mcp`) as `PROMPTLAB_PUBLIC_URL` **before starting the MCP server**. The public MCP URL is the origin plus `/mcp`. Keep both processes running.

## First-run owner password

The first server start creates these local private files beside the server:

- `.promptlab-oauth-password`: random owner password used on the OAuth consent page.
- `.promptlab-oauth-signing-key`: signing key for short-lived access tokens.
- `.promptlab-oauth-clients.json`: persisted dynamic OAuth client registrations.

Read the owner password locally in PowerShell:

```powershell
Get-Content .promptlab-oauth-password
```

Enter that password only in the OAuth consent page opened by ChatGPT. Do not paste it into ChatGPT configuration, messages, GitHub, or support requests. Never share any of the three files. The folder .gitignore excludes these files.

## Connect in ChatGPT

1. In ChatGPT on the web, open **Plugins** and select **+ → Add custom MCP server** (labels can vary by rollout).
2. Name it **EFAST PromptLab — Google Vids**.
3. Enter the public HTTPS MCP URL ending in `/mcp`.
4. Select **OAuth** authentication (not static Bearer token).
5. Continue the connection. ChatGPT should discover the protected-resource metadata, register its OAuth client, and open the EFAST PromptLab consent page.
6. Enter the local owner password from `.promptlab-oauth-password`, then approve.
7. Review the six discovered tools and the risk warning before creating/installing the app.

The OAuth authorization server implements authorization-code flow with PKCE S256, dynamic client registration, resource binding, short-lived signed access tokens, and per-request token verification. It is a single-owner local deployment, not a multi-user identity platform. Keep Node and Cloudflare Tunnel updated and do not expose any other local ports.

## Safety and operational notes

- The MCP server binds to loopback; only the Cloudflare HTTPS tunnel should expose port 8788.
- Unauthenticated MCP requests receive an RFC 9728 protected-resource metadata challenge.
- Only PromptLab tools are exposed; there are no tools to publish, follow, upload, or control a browser.
- The prompt archive remains read-only and untrusted.
- The Google Vids tool writes a prompt; it does not launch Google Vids or generate a video.
- PromptLab's deterministic functions do not require an external AI API key.
- A Cloudflare quick-tunnel URL changes when restarted. Update `PROMPTLAB_PUBLIC_URL`, restart the MCP process, and update the ChatGPT plugin URL after the URL changes.
- Keep the password, signing key, and client registry private. To revoke all existing access, stop the server, remove the client registry and signing key, generate a new owner password, then restart and reconnect.

## Automated tests

Run `npm test` from `esbv/mcp`. The suite checks Bearer parsing, Google Vids prompt formatting, protected-resource and authorization-server metadata, DCR, PKCE, token exchange, unsafe redirect rejection, and authenticated MCP initialization.
