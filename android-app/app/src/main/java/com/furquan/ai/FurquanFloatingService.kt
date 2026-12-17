package com.furquan.ai

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import kotlin.math.abs

/**
 * Foreground overlay service providing the draggable, resizable FURQUAN AI holographic bubble
 * above other Android applications when SYSTEM_ALERT_WINDOW permission is granted.
 */
class FurquanFloatingService : Service() {
    private var windowManager: WindowManager? = null
    private var bubbleView: View? = null
    private var panelView: View? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private val httpClient = OkHttpClient()

    companion object {
        const val CHANNEL_ID = "furquan_floating_channel"
        const val NOTIFICATION_ID = 4102
        const val PREFS_NAME = "furquan_overlay_prefs"
        const val ACTION_STOP = "com.furquan.ai.ACTION_STOP_FLOATING"
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        if (!Settings.canDrawOverlays(this)) {
            stopSelf()
            return START_NOT_STICKY
        }

        createNotificationChannel()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                buildPersistentNotification(),
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, buildPersistentNotification())
        }

        if (bubbleView == null) {
            attachFloatingBubble()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        bubbleView?.let { windowManager?.removeView(it) }
        panelView?.let { windowManager?.removeView(it) }
        bubbleView = null
        panelView = null
    }

    private fun attachFloatingBubble() {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val savedX = prefs.getInt("bubble_x", 40)
        val savedY = prefs.getInt("bubble_y", 220)
        val savedSize = prefs.getInt("bubble_size", 148)

        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager

        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            savedSize,
            savedSize,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = savedX
            y = savedY
        }
        layoutParams = params

        val orb = TextView(this).apply {
            text = "F"
            textSize = 20f
            setTextColor(Color.parseColor("#E0F2FE"))
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#E6050811"))
                setStroke(4, Color.parseColor("#38BDF8"))
            }
        }

        var initX = 0
        var initY = 0
        var touchX = 0f
        var touchY = 0f

        orb.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initX = params.x
                    initY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    params.x = initX + (event.rawX - touchX).toInt()
                    params.y = initY + (event.rawY - touchY).toInt()
                    windowManager?.updateViewLayout(orb, params)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    prefs.edit()
                        .putInt("bubble_x", params.x)
                        .putInt("bubble_y", params.y)
                        .apply()
                    if (abs(event.rawX - touchX) < 12 && abs(event.rawY - touchY) < 12) {
                        toggleQuickPanel()
                    }
                    true
                }
                else -> false
            }
        }

        bubbleView = orb
        windowManager?.addView(orb, params)
    }

    private fun toggleQuickPanel() {
        if (panelView != null) {
            windowManager?.removeView(panelView)
            panelView = null
            return
        }

        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val endpoint = prefs.getString("backend_url", "http://192.168.1.10:3000") ?: "http://192.168.1.10:3000"
        val token = prefs.getString("device_token", "") ?: ""

        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val panelParams = WindowManager.LayoutParams(
            860,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_DIM_BEHIND,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.CENTER
            dimAmount = 0.4f
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(36, 36, 36, 36)
            background = GradientDrawable().apply {
                cornerRadius = 32f
                setColor(Color.parseColor("#F20B1120"))
                setStroke(2, Color.parseColor("#38BDF8"))
            }
        }

        val title = TextView(this).apply {
            text = "FURQUAN AI Quick Panel"
            textSize = 16f
            setTextColor(Color.parseColor("#38BDF8"))
        }

        val replyText = TextView(this).apply {
            text = "Ask anything or start a cross-device task."
            textSize = 13f
            setTextColor(Color.parseColor("#E2E8F0"))
            setPadding(0, 16, 0, 16)
        }

        val input = EditText(this).apply {
            hint = "Type prompt..."
            setHintTextColor(Color.parseColor("#64748B"))
            setTextColor(Color.WHITE)
        }

        val sendBtn = Button(this).apply {
            text = "Send to FURQUAN"
            setOnClickListener {
                val prompt = input.text.toString().trim()
                if (prompt.isNotEmpty()) {
                    replyText.text = "Running..."
                    sendQuickPrompt(endpoint, token, prompt) { result ->
                        replyText.post { replyText.text = result }
                    }
                }
            }
        }

        val dashboardBtn = Button(this).apply {
            text = "Open Full Dashboard"
            setOnClickListener {
                val launch = Intent(this@FurquanFloatingService, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(launch)
                toggleQuickPanel()
            }
        }

        val closeBtn = Button(this).apply {
            text = "Minimize"
            setOnClickListener { toggleQuickPanel() }
        }

        container.addView(title)
        container.addView(replyText)
        container.addView(input)
        container.addView(sendBtn)
        container.addView(dashboardBtn)
        container.addView(closeBtn)

        panelView = container
        windowManager?.addView(container, panelParams)
    }

    private fun sendQuickPrompt(
        endpoint: String,
        token: String,
        prompt: String,
        callback: (String) -> Unit
    ) {
        val url = endpoint.trimEnd('/') + "/api/chat"
        val json = JSONObject().apply {
            put("prompt", prompt)
            put("sourceDevice", "android")
            put("sessionId", "default")
        }
        val req = Request.Builder()
            .url(url)
            .post(json.toString().toRequestBody("application/json".toMediaType()))
            .apply {
                if (token.isNotBlank()) addHeader("Authorization", "Bearer $token")
            }
            .build()

        httpClient.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                callback("Offline/Unreachable: ${e.message}")
            }

            override fun onResponse(call: Call, response: okhttp3.Response) {
                val raw = response.body?.string() ?: "{}"
                val content = try {
                    JSONObject(raw).optJSONObject("assistantMessage")?.optString("content") ?: raw
                } catch (_: Exception) {
                    raw
                }
                callback(content)
            }
        })
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "FURQUAN Floating Assistant",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Keeps the always-on-top FURQUAN holographic bubble active."
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildPersistentNotification(): Notification {
        val stopIntent = Intent(this, FurquanFloatingService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            0,
            stopIntent,
            PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("FURQUAN AI Floating Bubble Active")
            .setContentText("Tap the floating orb anywhere or open dashboard.")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .addAction(
                Notification.Action.Builder(
                    android.R.drawable.ic_menu_close_clear_cancel,
                    "Stop Bubble",
                    stopPending
                ).build()
            )
            .build()
    }
}
