import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 rounded-full border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-[#055ac8] hover:bg-sky-100 whitespace-nowrap transition-colors'
            : 'inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:brightness-105 whitespace-nowrap transition-all'
        }
      >
        <Download className="h-3.5 w-3.5" />
        <span>Instal Aplikasi</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3.5 py-2 text-xs font-medium text-[#0b2a5b] hover:bg-[#f4f8fd] whitespace-nowrap transition-colors"
        >
          <Smartphone className="h-3.5 w-3.5 text-[#0284e8]" />
          <span>Instal di iOS</span>
        </button>

        {showGuideModal && typeof document !== 'undefined' && createPortal(
          <div
            className="no-print fixed inset-0 z-[80] flex items-center justify-center bg-[#02153b]/55 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-sm rounded-2xl border border-blue-100 bg-white p-6 shadow-2xl">
              <h3 className="text-base font-bold text-[#07265c]">
                Instal SIAP-BOSku di iPhone / iPad
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-[#4a628a]">
                1. Ketuk tombol <strong>Bagikan (Share)</strong> pada bilah alat Safari.
                <br />
                2. Gulir ke bawah lalu pilih{' '}
                <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="mt-4 w-full rounded-full bg-[#062a6f] py-2 text-xs font-semibold text-white hover:bg-[#083892]"
              >
                Mengerti
              </button>
            </div>
          </div>,
          document.body
        )}
      </>
    );
  }

  return null;
};
