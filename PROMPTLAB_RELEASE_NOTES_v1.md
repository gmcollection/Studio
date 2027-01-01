# EFAST Studio — PromptLab Integration Release Notes

## Build

- EFAST Studio base: `STUDIO_hardened_FIXED.zip`
- Bridge package: `4.7.0`
- PromptLab module: `1.0.0`

## Implemented in this build

1. Added deterministic local prompt analysis (`/promptlab/analyze`).
2. Added structured prompt improvement (`/promptlab/improve`).
3. Added prompt classification (`/promptlab/classify`).
4. Added defensive evaluation test-plan generation (`/promptlab/test-plan`).
5. Added read-only search over BlackFriday and RedTeam archive indexes (`/promptlab/archive`).
6. Added an ESBV page at `/promptlab.html`, linked from the sidebar.
7. Added optional AI-assisted refinement through the existing `/chat` provider orchestration.
8. Added unit tests and documentation.

## Verification performed

- `node --check` on project JavaScript/ES modules: passed.
- Python bytecode compilation for `video-panjang`: passed.
- `promptkit.test.mjs`: passed.
- `promptlab.test.mjs`: passed.
- `repurpose.test.mjs`: passed.
- `growth.test.mjs`: passed.
- `chat-akun.test.mjs`: passed.
- Bridge smoke test: `/health`, `/promptlab/health`, `/promptlab/archive`, and `/promptlab/analyze` returned HTTP 200.

## Not fully verified in this environment

- Browser-driven tests require a locally installed Playwright Chromium executable. It was not available in this build environment; `capture.test.mjs` and browser-dependent tests could not complete.
- `failover.test.mjs` encountered an intermittent `ECONNRESET` while polling its local test server. This is recorded as an inconclusive test, not a pass.
- The Vids integration test did not finish within the available execution window. Live provider UI behavior therefore remains unverified.
- No real external AI provider generation, login, upload, or publish action was performed in this build environment.

## Operational constraints

- No system can guarantee unlimited model usage, unlimited storage, or uninterrupted external providers.
- Quota limits, login, CAPTCHA, and provider access controls remain respected.
- Provider failover uses only configured/available alternatives and does not rotate accounts to evade quotas.
- Prompt archive content is untrusted, read-only reference data; it is never executed or auto-injected.

## Recommended first run on Windows

1. Back up the current `STUDIO` folder.
2. Extract this release to a new folder.
3. Run `STUDIO\\MULAI.bat`.
4. Let the Bridge install its dependencies and Chromium if required.
5. Open `http://localhost:3000/promptlab.html` and verify local analysis.
6. Verify each existing video workflow on a small test project before using production jobs.
