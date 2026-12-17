package com.furquan.ai

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Consent-gated AccessibilityService.
 * Strictly avoids password fields and secure authentication screens.
 */
class FurquanAccessibilityService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val root = rootInActiveWindow ?: return
        if (containsSensitivePasswordField(root)) {
            // Immediately stand down on password/credential entry screens
            return
        }
    }

    override fun onInterrupt() {
        // Respect OS interruption immediately
    }

    private fun containsSensitivePasswordField(node: AccessibilityNodeInfo): Boolean {
        if (node.isPassword) return true
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            if (containsSensitivePasswordField(child)) return true
        }
        return false
    }
}
