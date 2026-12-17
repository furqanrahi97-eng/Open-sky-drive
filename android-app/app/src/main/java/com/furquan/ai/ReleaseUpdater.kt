package com.furquan.ai

import android.content.Context
import android.content.Intent
import android.os.Environment
import androidx.core.content.FileProvider
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest

data class AndroidReleaseInfo(
    val tagName: String,
    val version: String,
    val name: String,
    val notes: String,
    val publishedAt: String,
    val prerelease: Boolean,
    val apkName: String,
    val apkDownloadUrl: String,
    val apkSizeBytes: Long,
    val downloadCount: Int,
    val checksumUrl: String?,
    val htmlUrl: String
)

data class UpdateCheckResult(
    val configured: Boolean,
    val installedVersion: String,
    val installedVersionCode: Int,
    val updateAvailable: Boolean,
    val latestStable: AndroidReleaseInfo?,
    val history: List<AndroidReleaseInfo>,
    val error: String? = null
)

object ReleaseUpdater {
    private val client = OkHttpClient()
    private val slugRegex = Regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")

    fun sanitizeRepoSlug(raw: String): String {
        val clean = raw.trim()
            .removePrefix("https://github.com/")
            .removePrefix("http://github.com/")
            .removeSuffix(".git")
            .trimEnd('/')
        return if (clean.isNotEmpty() && !clean.contains("..") && slugRegex.matches(clean)) clean else ""
    }

    fun compareSemver(remoteVer: String, localVer: String): Int {
        fun parse(v: String): List<Int>? {
            val core = v.trim().removePrefix("v").removePrefix("V").substringBefore("-")
            val parts = core.split(".")
            if (parts.size < 3) return null
            return parts.take(3).map { it.toIntOrNull() ?: return null }
        }
        val r = parse(remoteVer) ?: return 0
        val l = parse(localVer) ?: return 0
        for (i in 0..2) {
            if (r[i] != l[i]) return if (r[i] > l[i]) 1 else -1
        }
        return 0
    }

    fun checkLatestReleases(repoRaw: String): UpdateCheckResult {
        val installedVer = BuildConfig.VERSION_NAME
        val installedCode = BuildConfig.VERSION_CODE
        val slug = sanitizeRepoSlug(repoRaw)
        if (slug.isEmpty()) {
            return UpdateCheckResult(
                configured = false,
                installedVersion = installedVer,
                installedVersionCode = installedCode,
                updateAvailable = false,
                latestStable = null,
                history = emptyList(),
                error = "Enter GitHub repository (owner/repo) to check for APK releases."
            )
        }

        return try {
            val req = Request.Builder()
                .url("https://api.github.com/repos/$slug/releases?per_page=15")
                .addHeader("Accept", "application/vnd.github+json")
                .addHeader("User-Agent", "FURQUAN-AI-Android/$installedVer")
                .build()

            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return UpdateCheckResult(
                        configured = true,
                        installedVersion = installedVer,
                        installedVersionCode = installedCode,
                        updateAvailable = false,
                        latestStable = null,
                        history = emptyList(),
                        error = "GitHub Releases API returned HTTP ${resp.code}"
                    )
                }

                val jsonText = resp.body?.string() ?: "[]"
                val arr = JSONArray(jsonText)
                val list = mutableListOf<AndroidReleaseInfo>()

                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    if (obj.optBoolean("draft", false)) continue
                    val assets = obj.optJSONArray("assets") ?: JSONArray()
                    var apkName = ""
                    var apkUrl = ""
                    var apkSize = 0L
                    var dlCount = 0
                    var shaUrl: String? = null

                    for (j in 0 until assets.length()) {
                        val a = assets.getJSONObject(j)
                        val name = a.optString("name", "")
                        if (name.endsWith(".apk", ignoreCase = true) && apkUrl.isEmpty()) {
                            apkName = name
                            apkUrl = a.optString("browser_download_url", "")
                            apkSize = a.optLong("size", 0L)
                            dlCount = a.optInt("download_count", 0)
                        } else if (name.endsWith(".apk.sha256", ignoreCase = true)) {
                            shaUrl = a.optString("browser_download_url", "")
                        }
                    }

                    val tagName = obj.optString("tag_name", "")
                    list.add(
                        AndroidReleaseInfo(
                            tagName = tagName,
                            version = tagName.removePrefix("v").removePrefix("V"),
                            name = obj.optString("name", tagName),
                            notes = obj.optString("body", "No release notes provided."),
                            publishedAt = obj.optString("published_at", ""),
                            prerelease = obj.optBoolean("prerelease", false),
                            apkName = apkName,
                            apkDownloadUrl = apkUrl,
                            apkSizeBytes = apkSize,
                            downloadCount = dlCount,
                            checksumUrl = shaUrl,
                            htmlUrl = obj.optString("html_url", "")
                        )
                    )
                }

                val latestStable = list.firstOrNull { !it.prerelease } ?: list.firstOrNull()
                val updateAvailable = latestStable != null &&
                    !latestStable.prerelease &&
                    compareSemver(latestStable.version, installedVer) > 0

                UpdateCheckResult(
                    configured = true,
                    installedVersion = installedVer,
                    installedVersionCode = installedCode,
                    updateAvailable = updateAvailable,
                    latestStable = latestStable,
                    history = list
                )
            }
        } catch (e: Exception) {
            UpdateCheckResult(
                configured = true,
                installedVersion = installedVer,
                installedVersionCode = installedCode,
                updateAvailable = false,
                latestStable = null,
                history = emptyList(),
                error = "Network check failed: ${e.message}"
            )
        }
    }

    fun downloadAndVerifyApk(
        context: Context,
        release: AndroidReleaseInfo,
        onProgress: (Float) -> Unit
    ): Result<File> {
        return try {
            if (release.apkDownloadUrl.isBlank()) {
                return Result.failure(IllegalStateException("No APK asset attached to ${release.tagName}."))
            }

            // 1. Fetch expected SHA-256 checksum if published
            var expectedSha: String? = null
            release.checksumUrl?.let { url ->
                val cReq = Request.Builder().url(url).build()
                client.newCall(cReq).execute().use { cResp ->
                    if (cResp.isSuccessful) {
                        val txt = cResp.body?.string() ?: ""
                        expectedSha = Regex("\\b([a-fA-F0-9]{64})\\b").find(txt)?.groupValues?.get(1)?.lowercase()
                    }
                }
            }

            // 2. Download APK with live progress tracking
            val dlDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: context.cacheDir
            val outFile = File(dlDir, release.apkName.ifBlank { "FURQUAN-AI-${release.tagName}.apk" })
            val req = Request.Builder().url(release.apkDownloadUrl).build()

            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    return Result.failure(IllegalStateException("APK download HTTP ${resp.code}"))
                }
                val body = resp.body ?: return Result.failure(IllegalStateException("Empty APK response"))
                val total = body.contentLength()
                val digest = MessageDigest.getInstance("SHA-256")
                var readTotal = 0L

                body.byteStream().use { input ->
                    FileOutputStream(outFile).use { output ->
                        val buf = ByteArray(8192)
                        while (true) {
                            val n = input.read(buf)
                            if (n <= 0) break
                            output.write(buf, 0, n)
                            digest.update(buf, 0, n)
                            readTotal += n
                            if (total > 0) {
                                onProgress((readTotal.toFloat() / total.toFloat()).coerceIn(0f, 1f))
                            }
                        }
                    }
                }

                val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
                if (expectedSha != null && actualSha != expectedSha) {
                    outFile.delete()
                    return Result.failure(
                        SecurityException("Checksum mismatch! Expected $expectedSha, got $actualSha")
                    )
                }
            }

            Result.success(outFile)
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    fun launchSystemInstaller(context: Context, apkFile: File) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", apkFile)
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(installIntent)
    }
}
