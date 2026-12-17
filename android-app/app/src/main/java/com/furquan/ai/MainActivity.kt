package com.furquan.ai

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

class MainActivity : ComponentActivity() {
    private val httpClient = OkHttpClient()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
                    onSubmitCommand = { endpoint, token, prompt, onResult ->
                        dispatchRemoteCommand(endpoint, token, prompt, onResult)
                    }
                )
            }
        }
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
    onSubmitCommand: (String, String, String, (String) -> Unit) -> Unit
) {
    var endpoint by remember { mutableStateOf("http://192.168.1.10:3000") }
    var token by remember { mutableStateOf("") }
    var prompt by remember { mutableStateOf("") }
    var statusText by remember { mutableStateOf("Ready to pair or send authorized command.") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF050811))
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(
            text = "FURQUAN AI",
            style = MaterialTheme.typography.headlineSmall,
            color = Color(0xFF38BDF8)
        )
        Text(
            text = "Android 16 Mobile Agent & Desktop Bridge",
            style = MaterialTheme.typography.bodySmall,
            color = Color(0xFF94A3B8)
        )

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

        Button(
            onClick = {
                if (prompt.isNotBlank()) {
                    statusText = "Sending command..."
                    onSubmitCommand(endpoint, token, prompt) { res ->
                        statusText = res
                    }
                }
            },
            modifier = Modifier.fillMaxWidth().height(48.dp)
        ) {
            Text("Send to FURQUAN Orchestrator")
        }

        Surface(
            color = Color(0xFF0B1120),
            modifier = Modifier.fillMaxWidth().weight(1f)
        ) {
            Text(
                text = statusText,
                color = Color(0xFFE2E8F0),
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(14.dp)
            )
        }
    }
}
