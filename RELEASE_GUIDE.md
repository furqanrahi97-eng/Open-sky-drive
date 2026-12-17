# FURQUAN AI — Android Release & APK Automation Guide

This guide explains how to configure Android release signing, trigger automated GitHub Releases via `.github/workflows/android-release.yml`, manage semantic versions, and let users download verified APKs inside FURQUAN AI.

---

## 1. One-Time Signing Keystore & GitHub Secrets Setup

Production APKs and AABs **must** be signed with a real release keystore. The release workflow deliberately fails rather than publishing an unsigned or debug-signed production APK.

### Step 1: Generate a Release Keystore Locally
```bash
keytool -genkey -v \
  -keystore furquan-release.keystore \
  -alias furquan_release \
  -keyalg RSA -keysize 4096 -validity 10000
```

### Step 2: Encode Keystore as Base64
```bash
base64 -w 0 furquan-release.keystore > keystore.b64.txt
```
*(Keep `furquan-release.keystore` backed up safely offline and delete `keystore.b64.txt` after uploading the secret. Never commit `.keystore` files to Git.)*

### Step 3: Add 4 Secrets in GitHub
Open **GitHub Repository → Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret Name | Value |
| :--- | :--- |
| `ANDROID_KEYSTORE_BASE64` | Contents of `keystore.b64.txt` |
| `ANDROID_KEYSTORE_PASSWORD` | Your keystore password |
| `ANDROID_KEY_ALIAS` | Key alias (e.g. `furquan_release`) |
| `ANDROID_KEY_PASSWORD` | Key password |

---

## 2. Semantic Versioning & Release Tagging

`version.json` is the single source of truth for `versionName` and `versionCode` across Android (`android-app/app/build.gradle.kts`), the backend update checker (`server/releases.ts`), and the web Release Dashboard.

### Bump Version Automatically
```bash
# Patch bump (e.g. 1.1.0 -> 1.1.1)
node scripts/bump-version.mjs patch

# Minor bump (e.g. 1.1.0 -> 1.2.0)
node scripts/bump-version.mjs minor

# Major bump (e.g. 1.1.0 -> 2.0.0)
node scripts/bump-version.mjs major

# Beta pre-release (e.g. 1.2.0-beta.1)
node scripts/bump-version.mjs minor --beta
```
`bump-version.mjs` increments `versionCode` monotonically, updates `version.json` and `CHANGELOG.md`, and refuses duplicate tags.

---

## 3. Publishing a GitHub Release

### Option A: Automatic Release on Git Tag Push (Recommended)
```bash
git add version.json CHANGELOG.md
git commit -m "chore(release): v1.1.1"
git tag -a v1.1.1 -m "FURQUAN AI v1.1.1"
git push origin main --follow-tags
```

### Option B: Manual Workflow Dispatch (Draft / Beta / Stable)
1. Open **Actions → FURQUAN AI Android Release & APK Publisher → Run workflow**.
2. Enter `release_tag` (e.g. `v1.1.1`), choose `release_type` (`stable`, `prerelease`, or `draft`), and toggle `build_aab`.

### What `.github/workflows/android-release.yml` Automates
1. Verifies `android-app/` Gradle structure, JDK 17, and Android SDK (`compileSdk 36`).
2. Runs Gradle dependency resolution and `:app:lintDebug`.
3. Checks that signing secrets are present and refuses to overwrite an existing stable release without explicit authorization.
4. Builds signed `FURQUAN-AI-v<version>-release.apk` and `.aab`.
5. Computes `.sha256` checksum files for integrity verification.
6. Uploads workflow artifacts and creates the GitHub Release with release notes, APK, AAB, and checksums attached via least-privilege `GITHUB_TOKEN`.

---

## 4. Downloading & Verifying the APK as a User

- **Web Dashboard**: Open the **Releases** tab, enter your connected `owner/repo` slug (or set `FURQUAN_GITHUB_REPO`), view **What's New**, and click **Download APK** or **Download & Verify SHA-256** (saves to `workspace/transfers/` and verifies against the published `.apk.sha256` asset).
- **Android App**: Launches the built-in **Update Checker**, compares installed vs latest stable SemVer, downloads the APK with live progress, verifies SHA-256 digest, and opens Android's official OS installation confirmation sheet (never installs silently).
