# Changelog

All notable releases of **FURQUAN AI** follow Semantic Versioning (`MAJOR.MINOR.PATCH`).

---

## [1.1.0] - 2026-12-17

### Added
- **Automated GitHub Release System**: Added `.github/workflows/android-release.yml` for JDK 17 + Android SDK 36 builds, Gradle validation, keystore-signed Release APK & AAB generation, SHA-256 checksum artifacts, and automatic GitHub Release publishing on `v*` tags.
- **Version Management**: Added `version.json` and `scripts/bump-version.mjs` for SemVer and monotonic Android `versionCode` management with duplicate-tag protection.
- **In-App Release Dashboard & APK Downloader**: Added the **Releases** tab (`ReleasesPanel.tsx`) and `/api/releases/*` endpoints fetching live data from the official GitHub Releases API with SHA-256 verification.
- **Android Update Checker**: Added `ReleaseUpdater.kt` inside the Android app to check GitHub Releases, verify APK checksums, show download progress, and launch Android's official OS install confirmation flow.
- **Universal AI Model Manager & Floating Assistant**: Added 12 provider plugins, AES-256-GCM server SQLite vault, draggable holographic floating assistant (`FloatingAssistant.tsx` & `FurquanFloatingService.kt`), and 10-step Setup Wizard.

## [1.0.0] - 2026-12-16

### Added
- Initial cross-platform FURQUAN AI ecosystem: Express + WebSocket orchestrator, 14 specialized agents, SQLite memory/audit logs, QR pairing, Windows 11 Tauri + Python client, and Android 16 Jetpack Compose companion.
