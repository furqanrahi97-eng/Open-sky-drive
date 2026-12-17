# FURQUAN AI — Universal Windows + Android AI Agent Ecosystem

FURQUAN AI is a ₹0-mandatory-budget, cross-platform AI agent ecosystem uniting a shared Node.js/TypeScript control server + SQLite memory layer, a futuristic black and electric-blue web/desktop command interface, a Windows 11 Tauri + Python computer-use client (`windows-client/`), and an Android 16 Jetpack Compose mobile app (`android-app/`).

---

## 1. Quick Start (Web & Shared Backend)

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.
- **Zero paid keys required**: Launches offline or online immediately using SQLite (`data/furquan.db`).
- **Optional Local AI (8 GB RAM CPU-compatible)**: Install [Ollama](https://ollama.com) and pull a small quantized model:
  ```bash
  ollama pull qwen2.5:3b
  ```
- **Optional Online Gemini Adapter**: Set `GEMINI_API_KEY` in environment secrets to enable server-side `@google/genai` (`gemini-4-hydrogen`) when Offline Mode is disabled.

---

## 2. Running Automated Tests

```bash
npm run lint
npm test
npm run build
```

---

## 3. Windows 11 Desktop Client (`windows-client/`)

1. Install Node.js 22+, Rust toolchain, and Python 3.11+.
2. Install Python computer-use dependencies:
   ```bash
   cd windows-client/python-agent
   pip install -r requirements.txt
   ```
3. Build the Windows NSIS installer (`FURQUAN-AI-Setup.exe`) via Tauri or run `.github/workflows/ci-and-release.yml` on GitHub Actions (`windows-latest`).

---

## 4. Android 16 Mobile App (`android-app/`)

1. Open `android-app/` in Android Studio or build with Gradle + JDK 17 (`compileSdk 36`, `targetSdk 36`).
2. Or use the **Live Android Companion** directly from your phone browser by scanning the QR code in the **Devices** tab (`/?mode=mobile&pairCode=...`).

---

## 5. ₹0 Cost Policy & Connectivity Limits

- **Local Wi-Fi Mode**: Completely free, encrypted over your local network using HMAC device bearer tokens and WebSocket sync.
- **Remote Internet Mode**: Recommended over Tailscale or a private self-hosted VPN. Strict symmetric NAT networks may require a self-hosted TURN relay if peer-to-peer WebRTC fails; public TURN hosting or cloud VPS hosting beyond free tiers is not included in the ₹0 budget.
