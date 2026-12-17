# FURQUAN AI — Universal Model-Independent Operating Assistant

FURQUAN AI is a ₹0-mandatory-budget, model-independent cross-platform AI agent ecosystem uniting a shared Node.js/TypeScript orchestrator + encrypted SQLite vault, a black & electric-blue web command interface with a draggable always-on-top Floating Assistant, a Windows 11 Tauri + Python desktop client (`windows-client/`), and an Android 16 Jetpack Compose + `SYSTEM_ALERT_WINDOW` mobile app (`android-app/`).

---

## 1. Universal AI Model Manager & Vault Security

- **12 Built-in Provider Plugins**: Ollama (Local), LM Studio (Local), Google Gemini, OpenAI, Anthropic Claude, DeepSeek, Qwen (Alibaba DashScope), Mistral, Groq, OpenRouter, Hugging Face Inference, plus **Custom OpenAI-Compatible API Endpoints** added at runtime without rebuilding.
- **Local-First Routing**: Automatically checks reachable local Ollama / LM Studio instances before routing to user-configured cloud providers, with customizable primary + fallback chains.
- **Encrypted Server SQLite Vault (`AES-256-GCM`)**: User API keys are encrypted server-side via `FURQUAN_VAULT_SECRET` (`server/vault.ts`), never written to browser `localStorage`, never exported in JSON model bundles, and never synced to paired devices.
- **Honest Health & Capability Detection**: Connection tests never fake success for unreachable servers, missing keys, or unsupported modalities (for example, image uploads are rejected cleanly on text-only models).

---

## 2. Quick Start (Web & Shared Backend)

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.
- **Zero paid keys required**: Launches offline or online immediately using SQLite (`data/furquan.db`).
- **Optional Local AI**: Install [Ollama](https://ollama.com) (`ollama pull qwen2.5:3b`) or [LM Studio](https://lmstudio.ai) (`http://127.0.0.1:1234/v1`).
- **Optional Vault Secret**: Set `FURQUAN_VAULT_SECRET` in your environment so encrypted API keys persist across server restarts.

---

## 3. Running Automated Tests

```bash
npm run lint
npm test
npm run build
```

---

## 4. Windows 11 Desktop Client (`windows-client/`)

1. Install Node.js 22+, Rust toolchain, and Python 3.11+.
2. Install Python computer-use dependencies:
   ```bash
   cd windows-client/python-agent
   pip install -r requirements.txt
   ```
3. Build the Windows NSIS installer (`FURQUAN-AI-Setup.exe`) via Tauri (`windows-client/src-tauri/tauri.conf.json` includes both the main dashboard and always-on-top transparent `floating` window) or run `.github/workflows/ci-and-release.yml` on GitHub Actions (`windows-latest`).

---

## 5. Android 16 Mobile App (`android-app/`)

1. Open `android-app/` in Android Studio or build with Gradle + JDK 17 (`compileSdk 36`, `targetSdk 36`).
2. `FurquanFloatingService.kt` provides the `SYSTEM_ALERT_WINDOW` foreground overlay bubble + persistent notification + drag/save position + quick panel.
3. Or open the **Live Android Companion** directly in your phone browser via QR code in the **Devices** tab (`/?mode=mobile&pairCode=...`).

---

## 6. Automated GitHub Releases & Android APK Download

- **Download Latest Android APK**: [FURQUAN AI Releases on GitHub (`furqanrahi97-eng/Open-sky-drive`)](https://github.com/furqanrahi97-eng/Open-sky-drive/releases/latest)
- **Workflow**: `.github/workflows/android-release.yml` builds signed Android APKs/AABs, generates `.sha256` checksums, and creates GitHub Releases automatically when semantic tags (`v1.0.0`, `v1.0.1`, etc.) are pushed.
- **Connected Repo**: Configured for `furqanrahi97-eng/Open-sky-drive` in `version.json` and the **Releases** tab to inspect release history, download counts, and verify APK checksums from the official GitHub Releases API.
- **Documentation**: See `RELEASE_GUIDE.md` for keystore/secrets setup and `CHANGELOG.md` for release history.

