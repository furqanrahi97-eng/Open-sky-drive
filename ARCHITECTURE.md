# FURQUAN AI — System Architecture (`ARCHITECTURE.md`)

## 1. Universal Ecosystem Topology

FURQUAN AI unifies three runtime surfaces under one shared orchestration and security model:

1. **Shared Control Backend (`server.ts` + `server/`)**:
   - Express HTTP API + WebSocket real-time hub on port `3000`.
   - SQLite (`node:sqlite`) persistence stored in `data/furquan.db` for tasks, conversations, memory, device identities, pairing challenges, and security audit logs.
   - Sandboxed workspace storage under `workspace/` with strict path-confinement checks.
2. **AI Orchestration Engine (`server/ai/`)**:
   - **Model Router**: Priority order `1. Local Ollama (http://localhost:11434)` -> `2. Free/Configured Gemini API (@google/genai)` -> `3. Explicit Offline Guidance` (never requires a paid API key to launch).
   - **Components**: Prompt Manager, Task Planner, Tool Registry, Agent Scheduler, Context Manager, Memory Manager, Permission Manager, Execution Monitor, Verification Engine.
   - **14 Specialized Agents**: Main Orchestrator, Desktop Computer Agent, Android Agent, Vision Agent, Voice Agent, Browser Agent, Research Agent, Coding Agent, File Agent, Document Agent, Planning Agent, Verification Agent, Memory Agent, Security Agent.
3. **Web Command Console & Live Mobile Companion (`src/`)**:
   - Desktop Home featuring the central holographic orb (Idle, Listening, Thinking, Working, Completed, Error states), live chat, voice input/output (English, Hindi, Hinglish), Task State Machine monitor, File & Document workbench, Coding Workspace, Browser Research agent, and Device Pairing panel.
   - Live Mobile Companion view (`/mobile` or tab toggle) connectible from a real Android phone over local Wi-Fi/HTTPS via QR pairing.
4. **Native Windows 11 Client (`windows-client/`)**:
   - Tauri (Rust) shell wrapping the control UI + Python computer-use service (`windows-client/python-agent/`) supporting authorized screen capture (`mss`), OCR/UI automation (`pyautogui`/`pywinauto` with UAC/secure-desktop respect), and local Ollama management optimized for 8 GB RAM CPU-only machines.
5. **Native Android 16 Client (`android-app/`)**:
   - Kotlin + Jetpack Compose + Material 3 app featuring voice/text assistant, QR pairing scanner, WebSocket remote desktop task dispatch, `AccessibilityService` (consent-gated), `MediaProjection` (explicit system prompt + foreground indicator), and Storage Access Framework file access.

---

## 2. Task Execution State Machine

```text
IDLE -> UNDERSTANDING -> PLANNING -> WAITING_FOR_PERMISSION -> EXECUTING -> VERIFYING -> COMPLETED
                                  \-> PAUSED / CANCELLED / FAILED (with Retry & Emergency Stop)
```

Every sensitive action (deleting files, executing commands, sending messages, modifying system settings, sharing screen previews, publishing/account actions) transitions the task to `WAITING_FOR_PERMISSION` and blocks execution until explicitly approved by the user.

---

## 3. Security & Zero-Cost Architecture

- **Device Pairing**: Ephemeral cryptographic pairing challenge + QR payload -> SHA-256 hashed bearer token stored in SQLite -> instant device revocation.
- **No Exposed Secrets**: `GEMINI_API_KEY` stays strictly server-side; zero API keys are persisted in conversation memory or client bundles.
- **SSRF & Path Confinement**: Browser Research agent validates `http:`/`https:` URLs and blocks loopback/private/link-local IPs; File/Coding workspace confines all reads/writes to `workspace/`.
- **₹0 Mandatory Budget**: Runs locally with SQLite, Web Speech API, optional Ollama local models, and open-source libraries. Remote internet relay limitations (NAT traversal / Tailscale / self-hosted TURN) are explicitly documented without hidden paid dependencies.
