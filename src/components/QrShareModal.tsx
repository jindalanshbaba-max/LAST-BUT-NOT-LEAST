import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode, X } from 'lucide-react';

interface QrShareModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  url: string;
  localDownloadUrl?: string;
  badgeText?: string;
  downloadFilename?: string;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

export const QrShareModal: React.FC<QrShareModalProps> = ({
  open,
  title,
  subtitle,
  url,
  localDownloadUrl,
  badgeText,
  downloadFilename,
  onClose,
  onToast,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !url) return;
    let cancelled = false;
    void QRCode.toDataURL(url, {
      width: 340,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b0e14', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, url]);

  if (!open) return null;

  const isPrivateDevPreview = /^https?:\/\/ais-dev-/i.test(url);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onToast?.('Link copied');
    } catch {
      onToast?.('Copy blocked by browser');
    }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#121722] border border-[#28344b] rounded-2xl p-6 max-w-md w-full shadow-[0_24px_80px_rgba(0,0,0,0.75)] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0b3d52] border border-[#00c4ff]/50 text-[#7fe3ff] flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-extrabold text-white leading-tight truncate">{title}</h3>
              <p className="text-xs text-[#94a3b8] mt-0.5">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR modal"
            className="w-9 h-9 rounded-xl bg-[#1a2232] border border-[#2a364d] text-[#cbd5e1] hover:text-white flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-white rounded-2xl p-4 flex flex-col items-center justify-center shadow-inner">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={title}
              className="w-60 h-60 sm:w-64 sm:h-64 object-contain select-none"
            />
          ) : (
            <div className="w-60 h-60 flex items-center justify-center text-sm font-semibold text-slate-500">
              Generating QR...
            </div>
          )}
          {badgeText && (
            <div className="mt-2 font-mono-num text-xs font-extrabold text-[#0b0e14] tracking-wide">
              {badgeText}
            </div>
          )}
        </div>

        {isPrivateDevPreview && (
          <div className="rounded-xl bg-amber-500/12 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200 leading-snug">
            Private Dev Preview link detected: external student phones need the public{' '}
            <strong>Shared App URL</strong> (or paste it in Live Poll &rarr; Join &rarr; Server URL).
          </div>
        )}

        <div className="rounded-xl bg-[#0c1018] border border-[#222c40] px-3 py-2 text-[11px] font-mono-num text-[#94a3b8] break-all max-h-16 overflow-y-auto">
          {url}
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 h-11 rounded-xl bg-[#1a2232] hover:bg-[#232e44] border border-[#2b3852] text-sm font-bold text-[#eef2f7] flex items-center justify-center gap-2 transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-[#10d47a]" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied' : 'Copy Link'}
          </button>

          {downloadFilename ? (
            <a
              href={localDownloadUrl || url}
              download={downloadFilename}
              className="flex-1 h-11 rounded-xl bg-[#10b981] hover:bg-[#059669] text-[#031d14] text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              Save PDF
            </a>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-11 rounded-xl bg-[#00c4ff] hover:bg-[#33d1ff] text-[#041822] text-sm font-extrabold transition-colors"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
