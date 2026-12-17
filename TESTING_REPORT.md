# FURQUAN AI — Verification & Testing Report (`TESTING_REPORT.md`)

## 1. Automated Verification Scope
All server, cryptographic vault, plugin routing, database schema, orchestration state machine, and workspace security behaviors are covered by `tests/furquan.test.ts`, Vite production bundling (`npm run build`), and TypeScript checking (`npm run lint`).

### Test Coverage Matrix
- **Universal AI Provider Registry**: Verifies all 12 provider plugins (`ollama`, `lmstudio`, `gemini`, `openai`, `anthropic`, `deepseek`, `qwen`, `mistral`, `groq`, `openrouter`, `huggingface`, `custom_openai`) register cleanly without hardcoded credentials.
- **Encrypted Server SQLite Vault (`AES-256-GCM`)**: Verifies round-trip encryption/decryption, masked preview formatting (`sk-p...3210`), zero secret leakage in public config listings/exports, and credential purge clearing all stored keys.
- **Honest Connection & Capability Checking**: Verifies unreachable local servers report `unreachable`, unconfigured cloud providers report `auth_error`, and image attachments on text-only models report `unsupported` instead of simulating vision responses.
- **Multi-Conversation & Usage Ledger**: Verifies creating, pinning, searching, renaming, deleting conversations, and token/USD ledger accumulation.
- **Path Confinement & SSRF Guard**: Verifies traversal escapes (`../package.json`, `../../etc/passwd`) and loopback/private/cloud-metadata URLs are blocked for external web research.
- **Orchestrator State Machine & Workflows**: Verifies `WAITING_FOR_PERMISSION` confirmation gates, approval/denial transitions, calendar ICS & video storyboard planning, and `Emergency Stop`.

## 2. Native Build Boundaries
- **Linux Host Environment**: Node.js `v22.24.0`, Python `3.11.2`, Vite `8.3.0`, React `19.0.1`, TypeScript `7.0.2`.
- **Windows 11 `.exe` & Android 16 `.apk`**: This container does not include `cargo`/NSIS or the Android SDK (`gradle`/`adb`). Native binaries are built cleanly via `.github/workflows/ci-and-release.yml` on `windows-latest` and `ubuntu-latest` with JDK 17 + Android SDK 36.
