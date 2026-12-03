import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install Aaj to Kal Academy App on this TV or Phone"
        className="h-11 px-3 rounded-xl bg-[#0b3d52] hover:bg-[#0e4d66] border border-[#00c4ff] text-[#7fe3ff] text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
      >
        <Download className="w-4 h-4" />
        <span className={compact ? 'hidden sm:inline' : ''}>Install App</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        title="Install Aaj to Kal Academy App"
        className="h-11 px-2.5 sm:px-3 rounded-xl border border-[#263042] bg-[#161c28] hover:bg-[#1d2534] text-[#cbd5e1] text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
      >
        <Smartphone className="w-4 h-4 text-[#10d47a]" />
        <span className="hidden xl:inline">App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#121722] border border-[#263248] p-5 shadow-2xl space-y-4 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/academy-logo.png"
                  alt="Aaj to Kal Academy"
                  className="w-11 h-11 rounded-xl border border-[#2a3447] object-cover"
                />
                <div>
                  <h3 className="text-base font-extrabold text-white">Install Aaj to Kal Academy</h3>
                  <p className="text-xs text-[#8c97ab]">Works fullscreen on Smart TV, Android &amp; iOS</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="w-9 h-9 rounded-xl bg-[#161c28] border border-[#263042] text-[#cbd5e1] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="p-3.5 rounded-xl bg-[#0d1119] border border-[#20293a] text-xs text-[#cbd5e1] space-y-2 leading-relaxed">
                <div>1. Tap the <strong>Share</strong> icon in Safari toolbar.</div>
                <div>2. Scroll down and tap <strong>Add to Home Screen</strong>.</div>
                <div>3. Open <strong>AajToKal</strong> from your home screen with full app icon.</div>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-[#0d1119] border border-[#20293a] text-xs text-[#cbd5e1] space-y-2 leading-relaxed">
                <div><strong>On Android Phone / Smart TV Chrome:</strong> Open the browser <strong>⋮ Menu</strong> and tap <strong>Install app</strong> / <strong>Add to Home screen</strong> (installs as a full standalone app with the Aaj to Kal Academy icon).</div>
                <div><strong>Need a standalone .apk file?</strong> Paste this app&apos;s published URL into <strong>PWABuilder.com</strong> (Android package) to download a signed <code>.apk</code> / Play Store bundle with the same logo &amp; icon.</div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-11 rounded-xl bg-[#00c4ff] text-[#041822] text-sm font-extrabold"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-[105] flex items-center gap-2 rounded-xl bg-[#2a1d0b] border border-[#7c5318] px-3.5 py-2 text-xs font-bold text-[#fde047] shadow-xl">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Offline Mode — Whiteboard works normally</span>
    </div>
  );
};
