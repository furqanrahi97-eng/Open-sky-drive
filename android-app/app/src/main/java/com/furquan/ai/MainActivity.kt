package com.furquan.ai

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

class MainActivity : ComponentActivity() {
    private val httpClient = OkHttpClient()
    private var selectedDocText by mutableStateOf("")

    private val openDocumentLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            uri?.let {
                try {
                    val content = contentResolver.openInputStream(it)?.bufferedReader()?.use { r ->
                        r.readText().take(4000)
                    } ?: ""
                    selectedDocText = "Attached SAF document (${it.lastPathSegment}):\n$content"
                } catch (e: Exception) {
                    selectedDocText = "Unable to read selected file: ${e.message}"
                }
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val prefs = getSharedPreferences(FurquanFloatingService.PREFS_NAME, Context.MODE_PRIVATE)
        if (prefs.getBoolean("floating_auto_restore", false) && Settings.canDrawOverlays(this)) {
            startFloatingBubbleService()
        }

        setContent {
            val obsidian = Color(0xFF050811)
            val surface = Color(0xFF0B1120)
            val electricBlue = Color(0xFF38BDF8)

            MaterialTheme(
                colorScheme = darkColorScheme(
                    background = obsidian,
                    surface = surface,
                    primary = electricBlue,
                    onBackground = Color(0xFFF1F5F9),
                    onSurface = Color(0xFFF1F5F9),
                )
            ) {
                FurquanAndroidScreen(
                    initialRepoSlug = prefs.getString("github_repo", BuildConfig.GITHUB_REPO) ?: BuildConfig.GITHUB_REPO,
                    hasOverlayPermission = { Settings.canDrawOverlays(this) },
                    attachedDocPreview = selectedDocText,
                    onSaveRepoSlug = { slug ->
                        prefs.edit().putString("github_repo", slug).apply()
                    },
                    onRequestOverlayPermission = {
                        val intent = Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:$packageName")
                        )
                        startActivity(intent)
                    },
                    onToggleFloatingBubble = { enable ->
                        prefs.edit().putBoolean("floating_auto_restore", enable).apply()
                        if (enable) startFloatingBubbleService() else stopFloatingBubbleService()
                    },
                    onPickDocument = {
                        openDocumentLauncher.launch(arrayOf("text/*", "application/json", "*/*"))
                    },
                    onOpenSystemSettings = {
                        startActivity(Intent(Settings.ACTION_SETTINGS))
                    },
                    onCopyClipboard = { text ->
                        val cb = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                        cb.setPrimaryClip(ClipData.newPlainText("FURQUAN AI", text))
                    },
                    onSubmitCommand = { endpoint, token, prompt, onResult ->
                        prefs.edit()
                            .putString("backend_url", endpoint)
                            .putString("device_token", token)
                            .apply()
                        dispatchRemoteCommand(endpoint, token, prompt, onResult)
                    }
                )
            }
        }
    }

    private fun startFloatingBubbleService() {
        val intent = Intent(this, FurquanFloatingService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
    }

    private fun stopFloatingBubbleService() {
        val intent = Intent(this, FurquanFloatingService::class.java).apply {
            action = FurquanFloatingService.ACTION_STOP
        }
        startService(intent)
    }

    private fun dispatchRemoteCommand(
        endpoint: String,
        deviceToken: String,
        prompt: String,
        onResult: (String) -> Unit
    ) {
        val cleanUrl = endpoint.trimEnd('/') + "/api/chat"
        val json = JSONObject().apply {
            put("prompt", prompt)
            put("sourceDevice", "android")
            put("sessionId", "default")
        }
        val reqBuilder = Request.Builder()
            .url(cleanUrl)
            .post(json.toString().toRequestBody("application/json".toMediaType()))

        if (deviceToken.isNotBlank()) {
            reqBuilder.addHeader("Authorization", "Bearer $deviceToken")
        }

        httpClient.newCall(reqBuilder.build()).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                runOnUiThread { onResult("Connection failed: ${e.message}") }
            }

            override fun onResponse(call: Call, response: Response) {
                val body = response.body?.string() ?: "{}"
                runOnUiThread { onResult(body) }
            }
        })
    }
}

@Composable
fun FurquanAndroidScreen(
    initialRepoSlug: String,
    hasOverlayPermission: () -> Boolean,
    attachedDocPreview: String,
    onSaveRepoSlug: (String) -> Unit,
    onRequestOverlayPermission: () -> Unit,
    onToggleFloatingBubble: (Boolean) -> Unit,
    onPickDocument: () -> Unit,
    onOpenSystemSettings: () -> Unit,
    onCopyClipboard: (String) -> Unit,
    onSubmitCommand: (String, String, String, (String) -> Unit) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var endpoint by remember { mutableStateOf("http://192.168.1.10:3000") }
    var token by remember { mutableStateOf("") }
    var prompt by remember { mutableStateOf("") }
    var statusText by remember { mutableStateOf("Ready to pair or send authorized command.") }
    var bubbleActive by remember { mutableStateOf(false) }

    // Update Checker & Releases state
    var repoSlug by remember { mutableStateOf(initialRepoSlug) }
    var updateResult by remember { mutableStateOf<UpdateCheckResult?>(null) }
    var checkingUpdate by remember { mutableStateOf(false) }
    var downloadProgress by remember { mutableStateOf<Float?>(null) }
    var updateMessage by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        if (repoSlug.isNotBlank()) {
            checkingUpdate = true
            updateResult = withContext(Dispatchers.IO) { ReleaseUpdater.checkLatestReleases(repoSlug) }
            checkingUpdate = false
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF050811))
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text(
            text = "FURQUAN AI",
            style = MaterialTheme.typography.headlineSmall,
            color = Color(0xFF38BDF8)
        )
        Text(
            text = "v${BuildConfig.VERSION_NAME} (Build ${BuildConfig.VERSION_CODE}) · Android 16 Agent & Update Checker",
            style = MaterialTheme.typography.bodySmall,
            color = Color(0xFF94A3B8)
        )

        // Update Notification Card
        Surface(color = Color(0xFF0B1120), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = "Release & Update Checker",
                    color = Color(0xFF38BDF8),
                    style = MaterialTheme.typography.titleSmall
                )
                OutlinedTextField(
                    value = repoSlug,
                    onValueChange = { repoSlug = it },
                    label = { Text("GitHub Repo (owner/repo)") },
                    modifier = Modifier.fillMaxWidth()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedButton(
                        onClick = {
                            onSaveRepoSlug(repoSlug)
                            scope.launch {
                                checkingUpdate = true
                                updateMessage = ""
                                updateResult = withContext(Dispatchers.IO) {
                                    ReleaseUpdater.checkLatestReleases(repoSlug)
                                }
                                checkingUpdate = false
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text(if (checkingUpdate) "Checking..." else "Check for Updates")
                    }
                }

                updateResult?.let { res ->
                    if (res.error != null) {
                        Text(text = res.error, color = Color(0xFFFBBF24), style = MaterialTheme.typography.bodySmall)
                    } else if (res.updateAvailable && res.latestStable != null) {
                        val rel = res.latestStable
                        Text(
                            text = "Update available: ${rel.tagName} (${rel.apkSizeBytes / 1024} KB)",
                            color = Color(0xFF34D399),
                            style = MaterialTheme.typography.bodyMedium
                        )
                        Text(
                            text = rel.notes.take(400),
                            color = Color(0xFFCBD5E1),
                            style = MaterialTheme.typography.bodySmall
                        )
                        downloadProgress?.let { prog ->
                            LinearProgressIndicator(progress = { prog }, modifier = Modifier.fillMaxWidth())
                        }
                        Button(
                            onClick = {
                                scope.launch {
                                    downloadProgress = 0.05f
                                    updateMessage = "Downloading & verifying SHA-256..."
                                    val outcome = withContext(Dispatchers.IO) {
                                        ReleaseUpdater.downloadAndVerifyApk(context, rel) { p ->
                                            downloadProgress = p
                                        }
                                    }
                                    downloadProgress = null
                                    outcome.onSuccess { apkFile ->
                                        updateMessage = "Checksum verified. Opening Android install confirmation..."
                                        ReleaseUpdater.launchSystemInstaller(context, apkFile)
                                    }.onFailure { err ->
                                        updateMessage = "Update failed: ${err.message}"
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("Download & Install ${rel.tagName}")
                        }
                    } else if (res.latestStable != null) {
                        Text(
                            text = "Up to date (Latest: ${res.latestStable.tagName})",
                            color = Color(0xFF94A3B8),
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
                if (updateMessage.isNotBlank()) {
                    Text(text = updateMessage, color = Color(0xFF38BDF8), style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        OutlinedTextField(
            value = endpoint,
            onValueChange = { endpoint = it },
            label = { Text("Desktop / Backend URL") },
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = token,
            onValueChange = { token = it },
            label = { Text("Paired Device Bearer Token") },
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = prompt,
            onValueChange = { prompt = it },
            label = { Text("Voice or Text Instruction") },
            modifier = Modifier.fillMaxWidth()
        )

        if (attachedDocPreview.isNotBlank()) {
            Text(
                text = attachedDocPreview.take(180),
                color = Color(0xFF38BDF8),
                style = MaterialTheme.typography.bodySmall
            )
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Button(
                onClick = {
                    val combined = if (attachedDocPreview.isNotBlank()) {
                        "$prompt\n\n$attachedDocPreview"
                    } else {
                        prompt
                    }
                    if (combined.isNotBlank()) {
                        statusText = "Sending command..."
                        onSubmitCommand(endpoint, token, combined) { res ->
                            statusText = res
                        }
                    }
                },
                modifier = Modifier.weight(1f).height(48.dp)
            ) {
                Text("Send Command")
            }

            OutlinedButton(
                onClick = onPickDocument,
                modifier = Modifier.height(48.dp)
            ) {
                Text("Pick File (SAF)")
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedButton(
                onClick = {
                    if (!hasOverlayPermission()) {
                        onRequestOverlayPermission()
                    } else {
                        bubbleActive = !bubbleActive
                        onToggleFloatingBubble(bubbleActive)
                    }
                },
                modifier = Modifier.weight(1f).height(48.dp)
            ) {
                Text(
                    if (!hasOverlayPermission()) "Grant Overlay Permission"
                    else if (bubbleActive) "Stop Floating Bubble"
                    else "Start Floating Bubble"
                )
            }

            OutlinedButton(
                onClick = onOpenSystemSettings,
                modifier = Modifier.height(48.dp)
            ) {
                Text("Settings")
            }
        }

        Surface(
            color = Color(0xFF0B1120),
            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 140.dp)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    text = statusText,
                    color = Color(0xFFE2E8F0),
                    style = MaterialTheme.typography.bodySmall
                )
                TextButton(onClick = { onCopyClipboard(statusText) }) {
                    Text("Copy Output to Clipboard")
                }
            }
        }
    }
}
