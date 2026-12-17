import { useState } from 'react';
import { Laptop, QrCode, ShieldOff, Smartphone, Wifi } from 'lucide-react';
import type { PairedDevice, PairingChallenge } from '../../shared/types.ts';

export function DevicesPanel({
  devices,
  onDevicesChanged,
  onTriggerCrossCommand,
  onOpenMobileMode,
}: {
  devices: PairedDevice[];
  onDevicesChanged: (devices: PairedDevice[]) => void;
  onTriggerCrossCommand: (prompt: string, sourceDevice: 'windows' | 'android' | 'web') => void;
  onOpenMobileMode: (pairCode?: string) => void;
}) {
  const [challenge, setChallenge] = useState<PairingChallenge | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [deviceName, setDeviceName] = useState('Pixel 10 Android');
  const [platform, setPlatform] = useState<'android' | 'windows'>('android');
  const [connMode, setConnMode] = useState<'local_wifi' | 'remote_tunnel'>('local_wifi');
  const [pairStatus, setPairStatus] = useState('');
  const [issuedToken, setIssuedToken] = useState('');

  const handleGenerateQr = async () => {
    setPairStatus('');
    const res = await fetch('/api/pairing/challenge', { method: 'POST' });
    const data = await res.json();
    if (res.ok) {
      setChallenge(data);
      setManualCode(data.code);
    }
  };

  const handleCompletePairing = async () => {
    setPairStatus('');
    const res = await fetch('/api/pairing/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: manualCode,
        deviceName,
        platform,
        connectionMode: connMode,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setIssuedToken(data.token);
      setPairStatus(`Paired ${data.device.name} (${data.device.id})`);
      const listRes = await fetch('/api/devices');
      const listData = await listRes.json();
      if (listRes.ok) onDevicesChanged(listData.devices);
    } else {
      setPairStatus(data.error || 'Pairing failed');
    }
  };

  const handleRevoke = async (id: string) => {
    const res = await fetch(`/api/devices/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
    const data = await res.json();
    if (res.ok) onDevicesChanged(data.devices);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-100">Cryptographic Device Pairing</h3>
              <p className="text-xs text-slate-400 mt-1">
                Scan the QR code from Android 16 or enter the 5-minute pairing code to issue an HMAC device token.
              </p>
            </div>
            <button
              onClick={handleGenerateQr}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 whitespace-nowrap shrink-0"
            >
              <QrCode className="w-4 h-4" />
              Generate QR
            </button>
          </div>

          {challenge && (
            <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-xl bg-[#050811] border border-slate-800">
              <img
                src={challenge.qrDataUrl}
                alt="FURQUAN AI Device Pairing QR Code"
                className="w-40 h-40 rounded-lg border border-slate-800 shrink-0"
              />
              <div className="space-y-2 min-w-0">
                <p className="text-xs text-slate-400">One-Time Pairing Code</p>
                <p className="text-2xl font-mono font-semibold tracking-widest text-sky-400 tabular-nums">
                  {challenge.code}
                </p>
                <p className="text-xs text-slate-400">
                  Expires at {new Date(challenge.expiresAt).toLocaleTimeString()}
                </p>
                <button
                  onClick={() => onOpenMobileMode(challenge.code)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-sky-500/40 text-sky-300 hover:bg-sky-500/10"
                >
                  Open Live Android Companion Preview
                </button>
              </div>
            </div>
          )}

          <div className="space-y-3 border-t border-slate-800/80 pt-4">
            <h4 className="text-xs font-semibold text-slate-300">Verify & Register Device</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Pairing Code"
                className="px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100 font-mono"
              />
              <input
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Device Name"
                className="px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
              />
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as 'android' | 'windows')}
                className="px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
              >
                <option value="android">Android 16 Mobile</option>
                <option value="windows">Windows 11 Desktop</option>
              </select>
              <select
                value={connMode}
                onChange={(e) => setConnMode(e.target.value as 'local_wifi' | 'remote_tunnel')}
                className="px-3 py-2 text-xs rounded-lg bg-[#050811] border border-slate-800 text-slate-100"
              >
                <option value="local_wifi">Local Wi-Fi Discovery</option>
                <option value="remote_tunnel">Tailscale / Private VPN</option>
              </select>
            </div>
            <button
              onClick={handleCompletePairing}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-100"
            >
              Verify Pairing
            </button>
            {pairStatus && <p className="text-xs text-sky-300">{pairStatus}</p>}
            {issuedToken && (
              <div className="p-3 rounded-lg bg-[#050811] border border-slate-800 text-xs space-y-1">
                <p className="text-slate-400">Device Bearer Token (copy once; hashed in SQLite):</p>
                <p className="font-mono text-emerald-300 break-all">{issuedToken}</p>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-6 border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-100">Connected Ecosystem Devices</h3>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {devices.filter((d) => d.status !== 'revoked').length} active
            </span>
          </div>

          {devices.length === 0 ? (
            <div className="p-6 rounded-lg border border-slate-800/80 bg-[#050811] text-center">
              <p className="text-xs text-slate-300">No devices paired yet.</p>
              <p className="text-xs text-slate-500 mt-1">
                Generate a QR code or pair the Android Companion to synchronize tasks across devices.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {devices.map((dev) => (
                <div key={dev.id} className="py-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {dev.platform === 'windows' ? (
                      <Laptop className="w-5 h-5 text-sky-400 shrink-0" />
                    ) : (
                      <Smartphone className="w-5 h-5 text-sky-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-100 truncate">{dev.name}</p>
                      <p className="text-xs text-slate-400 truncate">
                        {dev.platform} · {dev.connectionMode} · {dev.status}
                      </p>
                    </div>
                  </div>
                  {dev.status !== 'revoked' && (
                    <button
                      onClick={() => handleRevoke(dev.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-900/60 hover:bg-red-950/40 text-red-300 shrink-0"
                    >
                      <ShieldOff className="w-3.5 h-3.5" />
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-slate-800/80 pt-4 space-y-3">
            <h4 className="text-xs font-semibold text-slate-300">Cross-Device Scenarios</h4>
            <div className="grid grid-cols-1 gap-2">
              <button
                onClick={() =>
                  onTriggerCrossCommand('Open my laptop browser and research AI tools', 'android')
                }
                className="text-left px-3.5 py-2.5 text-xs rounded-lg border border-slate-800 bg-[#050811] hover:border-sky-500/50 text-slate-200 transition-colors"
              >
                Android to Windows: Open laptop browser and research AI tools
              </button>
              <button
                onClick={() => onTriggerCrossCommand('Send this project to my phone', 'windows')}
                className="text-left px-3.5 py-2.5 text-xs rounded-lg border border-slate-800 bg-[#050811] hover:border-sky-500/50 text-slate-200 transition-colors"
              >
                Windows to Android: Package starter-automation ZIP and transfer to phone
              </button>
              <button
                onClick={() => onTriggerCrossCommand('Show me what my laptop is doing', 'android')}
                className="text-left px-3.5 py-2.5 text-xs rounded-lg border border-slate-800 bg-[#050811] hover:border-sky-500/50 text-slate-200 transition-colors"
              >
                Android to Windows: Request authorized laptop screen preview
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="border border-slate-800/80 bg-[#0B1120] rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2">
          <Wifi className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Connectivity, Native Packages & Zero-Cost Boundaries
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs text-slate-300 leading-relaxed pt-2">
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-100">Windows 11 Client (windows-client/)</p>
            <p className="text-slate-400">
              Tauri + Rust shell + Python computer-use service (mss, pywinauto, Ollama monitor). Built into FURQUAN-AI-Setup.exe via GitHub Actions.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-100">Android 16 App (android-app/)</p>
            <p className="text-slate-400">
              Kotlin + Jetpack Compose + Material 3 with consent-gated AccessibilityService, MediaProjection, and SAF. Built into FURQUAN-AI.apk via GitHub Actions.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-100">Remote Internet & ₹0 Limits</p>
            <p className="text-slate-400">
              Local Wi-Fi is 100% free. Remote access uses Tailscale/VPN or self-hosted signaling; strict symmetric NATs may require a self-hosted TURN relay.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
