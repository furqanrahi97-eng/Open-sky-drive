# FURQUAN AI — Feature Status Matrix (`FEATURE_STATUS.md`)

| Capability | Status | Runtime Surface | Verification Notes |
| :--- | :--- | :--- | :--- |
| Universal AI Model Manager (12 Plugins + Custom) | Complete | `server/ai/providerPlugins.ts`, `ModelMarketplacePanel.tsx` | Runtime add/edit/import/export, free/local filters, comparison |
| Encrypted Server Credential Vault (`AES-256-GCM`) | Complete | `server/vault.ts`, `server/db.ts`, `PrivacyPanel.tsx` | Never synced to devices or exposed to browser |
| Live Connection Health & Capability Guard | Complete | `server/ai/modelRouter.ts` | Honest unreachable/auth_error/unsupported status + fallback |
| Token Usage & Cost Ledger | Complete | `server/db.ts`, `ModelMarketplacePanel.tsx` | Input/output tokens & USD estimate tracking |
| Floating AI Assistant (Web Draggable Orb + Panel) | Complete | `src/components/FloatingAssistant.tsx` | Drag, resize, opacity, voice, multimodal, web search, tasks |
| 10-Step First-Time Setup Wizard + Banner | Complete | `src/components/SetupWizardModal.tsx`, `src/App.tsx` | Quick-start banner on Home; skips optional steps cleanly |
| Multi-Conversation & Multimodal SSE Chat | Complete | `src/App.tsx`, `server.ts` (`/api/chat/stream`) | Create/rename/pin/search, image + doc upload, per-chat model |
| 14 Specialized Agents & State Machine | Complete | `server/ai/orchestrator.ts`, `WorkspaceHub.tsx` | Permission gates, Calendar/Video workflows, Emergency Stop |
| QR Device Pairing & Safe Cross-Device Sync | Complete | `server/pairing.ts`, `server.ts` (`/ws`) | Shares chats, tasks & compatible model metadata (no keys) |
| Voice Assistant (EN / HI / Hinglish) | Complete | `src/hooks/useVoiceAssistant.ts` | Web Speech STT + TTS + interrupt |
| File, Coding & Browser Research Agents | Complete | `server/agents/*.ts`, `WorkspaceHub.tsx` | Path-confined `workspace/`, isolated runner, SSRF guard |
| Windows 11 Desktop & Floating Window Source | Source Complete (CI Build) | `windows-client/` | Tauri `main` + `floating` always-on-top window + Python allowlist |
| Android 16 Overlay Bubble & Companion Source | Source Complete (CI Build) | `android-app/` | `SYSTEM_ALERT_WINDOW` foreground service + SAF + Compose UI |
| GitHub Actions CI & Release | Complete | `.github/workflows/ci-and-release.yml` | Automated tests, EXE, and APK |
| Automated Test Suite | Complete | `tests/furquan.test.ts` | Verified with `npm test` |
