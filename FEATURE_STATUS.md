# FURQUAN AI — Feature Status Matrix (`FEATURE_STATUS.md`)

| Capability | Status | Runtime Surface | Verification Notes |
| :--- | :--- | :--- | :--- |
| Repository Audit & Docs | Complete | Root Markdown Docs | Audited & documented |
| Shared Express + WebSocket Backend | Complete | `server.ts` | Port 3000 + live `/ws` sync |
| SQLite Memory & Audit Logs | Complete | `server/db.ts` | `node:sqlite` + secret redaction |
| Model Router (Ollama + Gemini + Offline) | Complete | `server/ai/modelRouter.ts` | Local-first priority |
| 14 Specialized Agents & State Machine | Complete | `server/ai/orchestrator.ts` | Permission gates & Emergency Stop |
| QR Device Pairing & Revocation | Complete | `server/pairing.ts` | HMAC tokens + QR PNG generation |
| Voice Assistant (EN / HI / Hinglish) | Complete | `src/hooks/useVoiceAssistant.ts` | Web Speech STT + TTS + interrupt |
| File & Document Agent (ZIP / SHA-256) | Complete | `server/agents/fileAgent.ts` | Path-confined `workspace/` |
| Coding Workspace & Safe Runner | Complete | `server/agents/codingAgent.ts` | Isolated Node/Python checks |
| Browser Research Agent | Complete | `server/agents/browserAgent.ts` | SSRF-protected fetch & extraction |
| Holographic Desktop & Android Companion UI | Complete | `src/` | Electric-blue dark-mode interface |
| Windows 11 Native Client Source | Source Complete (CI Build) | `windows-client/` | Tauri + Rust + Python; requires Windows CI for `.exe` |
| Android 16 Native App Source | Source Complete (CI Build) | `android-app/` | Kotlin + Compose; requires Android SDK CI for `.apk` |
| GitHub Actions CI & Release | Complete | `.github/workflows/ci-and-release.yml` | Automated tests, EXE, and APK |
| Automated Test Suite | Complete | `tests/furquan.test.ts` | Verified with `npm test` |
