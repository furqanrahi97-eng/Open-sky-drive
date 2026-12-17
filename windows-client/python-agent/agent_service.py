"""
FURQUAN AI — Windows 11 Authorized Computer-Use Agent Service
Implements an observe-plan-act-verify loop with explicit user permission gates,
screen-state hashing, allowlisted Windows app launching, memory monitoring
(8 GB RAM CPU profile), and local Ollama / LM Studio probing.
"""

import hashlib
import json
import os
import subprocess
import time
import urllib.request
from typing import Any, Dict, Optional

try:
    import psutil
except ImportError:
    psutil = None

try:
    import mss
except ImportError:
    mss = None

try:
    import pyautogui
    pyautogui.FAILSAFE = True
except ImportError:
    pyautogui = None


BACKEND_WS_HTTP = os.environ.get("FURQUAN_BACKEND_URL", "http://127.0.0.1:3000")
OLLAMA_URL = os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434")
LMSTUDIO_URL = os.environ.get("LMSTUDIO_BASE_URL", "http://127.0.0.1:1234/v1")

# Strict Windows application launch allowlist (never shell=True)
ALLOWED_WINDOWS_APPS = {
    "notepad": ["notepad.exe"],
    "calculator": ["calc.exe"],
    "explorer": ["explorer.exe"],
    "edge": ["msedge.exe"],
    "settings": ["cmd", "/c", "start", "ms-settings:"],
}


def check_system_memory_budget() -> Dict[str, Any]:
    if not psutil:
        return {"available": False, "note": "Install psutil for RAM monitoring"}
    vm = psutil.virtual_memory()
    return {
        "total_gb": round(vm.total / (1024 ** 3), 2),
        "available_gb": round(vm.available / (1024 ** 3), 2),
        "percent_used": vm.percent,
        "recommended_profile": "single_3b_q4_k_m" if vm.total <= 9 * (1024 ** 3) else "standard",
    }


def capture_authorized_screen_hash(consent_granted: bool) -> Optional[str]:
    """Never capture screen unless explicit user consent is active for this session."""
    if not consent_granted:
        raise PermissionError("Screen capture blocked: explicit user consent is required.")
    if not mss:
        return None
    with mss.mss() as sct:
        monitor = sct.monitors[1]
        shot = sct.grab(monitor)
        return hashlib.sha256(shot.rgb).hexdigest()


def launch_permitted_app(app_key: str, consent_granted: bool) -> Dict[str, Any]:
    """Launch an allowlisted Windows desktop application after explicit user approval."""
    if not consent_granted:
        return {
            "status": "WAITING_FOR_PERMISSION",
            "reason": f"Launching '{app_key}' requires explicit user approval.",
        }
    cmd = ALLOWED_WINDOWS_APPS.get(app_key.lower().strip())
    if not cmd:
        return {
            "status": "FAILED",
            "reason": f"App '{app_key}' is not in the Windows security allowlist.",
        }
    if os.name != "nt":
        return {
            "status": "FAILED",
            "reason": "Native Windows app launch is only available on Windows 11 hosts.",
        }
    subprocess.Popen(cmd, shell=False)
    return {"status": "COMPLETED", "launched": app_key}


def observe_plan_act_verify(
    action: str,
    consent_granted: bool,
    x: Optional[int] = None,
    y: Optional[int] = None,
    text: Optional[str] = None,
) -> Dict[str, Any]:
    if not consent_granted:
        return {
            "status": "WAITING_FOR_PERMISSION",
            "reason": "Desktop control action requires explicit user approval.",
        }

    before_hash = capture_authorized_screen_hash(consent_granted=True)

    if action == "click" and pyautogui and x is not None and y is not None:
        pyautogui.click(x=x, y=y)
    elif action == "type" and pyautogui and text:
        pyautogui.write(text, interval=0.02)
    elif action == "observe":
        pass
    else:
        return {"status": "FAILED", "reason": f"Action '{action}' unavailable or missing arguments"}

    time.sleep(0.25)
    after_hash = capture_authorized_screen_hash(consent_granted=True)
    return {
        "status": "COMPLETED",
        "before_hash": before_hash,
        "after_hash": after_hash,
        "ui_changed": before_hash != after_hash,
    }


def probe_ollama_models() -> Dict[str, Any]:
    try:
        with urllib.request.urlopen(f"{OLLAMA_URL}/api/tags", timeout=1.5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return {"reachable": False, "error": str(exc)}


def probe_lm_studio_models() -> Dict[str, Any]:
    try:
        with urllib.request.urlopen(f"{LMSTUDIO_URL}/models", timeout=1.5) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return {"reachable": False, "error": str(exc)}


if __name__ == "__main__":
    print(json.dumps({
        "service": "furquan-windows-agent",
        "memory": check_system_memory_budget(),
        "ollama": probe_ollama_models(),
        "lmstudio": probe_lm_studio_models(),
    }, indent=2))
