import React, { useState } from 'react';
import { KeyRound, Lock, School, ShieldCheck } from 'lucide-react';
import {
  isValidNpsnFormat,
  normalizeNpsn,
  parseActivationCode,
  verifyOfflineActivationCode,
} from '../utils/offlineLicense';
import { AdminLicenseModal } from './AdminLicenseModal';

interface ActivationGateProps {
  defaultNpsn?: string;
  lockNotice?: string | null;
  onActivated: (license: { code: string; npsn: string; expiresAt: string | null }) => Promise<void> | void;
}

export const ActivationGate: React.FC<ActivationGateProps> = ({
  defaultNpsn = '',
  lockNotice = null,
  onActivated,
}) => {
  const [npsn, setNpsn] = useState(normalizeNpsn(defaultNpsn));
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(lockNotice);
  const [adminOpen, setAdminOpen] = useState(false);

  const handleCodeChange = (value: string) => {
    setCode(value);
    setError(null);
    if (!npsn.trim()) {
      const parsed = parseActivationCode(value);
      if (parsed && isValidNpsnFormat(parsed.npsn)) {
        setNpsn(parsed.npsn);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanNpsn = normalizeNpsn(npsn);
    if (!isValidNpsnFormat(cleanNpsn)) {
      setError('Masukkan NPSN sekolah yang valid (8 digit angka).');
      return;
    }

    if (!code.trim()) {
      setError('Masukkan kode aktivasi yang diterbitkan untuk sekolah Anda.');
      return;
    }

    setVerifying(true);
    try {
      const result = await verifyOfflineActivationCode(code, cleanNpsn);
      if (!result.valid) {
        setError(result.reason);
        return;
      }
      await onActivated({
        code: result.code,
        npsn: result.npsn,
        expiresAt: result.expiresAt,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memverifikasi kode aktivasi.'
      );
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-[#07327e] via-[#04235e] to-[#02153b] px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-blue-200/30 bg-white shadow-2xl">
        <div className="border-b border-blue-100 bg-[#f4f8fd] px-6 py-6 text-center">
          <div className="mx-auto mb-3 flex h-16 w-40 items-center justify-center rounded-2xl border border-blue-100 bg-white px-3 py-2 shadow-xs">
            <img
              src="/assets/aistudio/Logo_Profesional_SI-BOSku_bf797031.png"
              alt="Logo SI-BOSku"
              className="h-12 w-auto object-contain"
            />
          </div>
          <h1 className="font-display text-lg font-extrabold text-[#07265c]">
            Aktivasi Aplikasi SI-BOSku
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[#4a628a]">
            Aplikasi ini dilindungi <strong>lisensi offline terkunci NPSN</strong>.
            Masukkan NPSN dan Kode Aktivasi sekolah Anda untuk membuka akses.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          <div>
            <label
              htmlFor="act-npsn"
              className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]"
            >
              NPSN Sekolah (8 Digit)
            </label>
            <div className="relative">
              <School className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#4a628a]" />
              <input
                id="act-npsn"
                type="text"
                inputMode="numeric"
                maxLength={8}
                value={npsn}
                onChange={(e) => {
                  setNpsn(e.target.value.replace(/\D+/g, ''));
                  setError(null);
                }}
                placeholder="Contoh: 40307113"
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] py-2.5 pr-3 pl-9 font-mono text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="act-code"
              className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]"
            >
              Kode Aktivasi Sekolah
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[#4a628a]" />
              <textarea
                id="act-code"
                rows={3}
                value={code}
                onChange={(e) => handleCodeChange(e.target.value)}
                placeholder="Tempel kode aktivasi di sini (SIBOS-XXXXXXXX-...)"
                className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] py-2.5 pr-3 pl-9 font-mono text-xs leading-relaxed text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={verifying}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:brightness-105 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {verifying ? 'Memverifikasi Lisensi...' : 'Aktifkan Aplikasi'}
          </button>

          <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#4a628a]">
            <div className="flex items-start gap-2">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0284e8]" />
              <span>
                Verifikasi berjalan <strong>100% offline</strong> di perangkat ini.
                Setelah aktif, NPSN sekolah terkunci sesuai kode lisensi yang digunakan.
              </span>
            </div>
          </div>
        </form>

        <div className="border-t border-blue-100 bg-[#f4f8fd] px-6 py-3 text-center">
          <button
            type="button"
            onClick={() => setAdminOpen(true)}
            className="text-xs font-medium text-[#4a628a] underline-offset-2 hover:text-[#0284e8] hover:underline"
          >
            Panel Pembuat Kode Aktivasi (Pemilik)
          </button>
        </div>
      </div>

      <AdminLicenseModal
        open={adminOpen}
        defaultNpsn={npsn}
        onClose={() => setAdminOpen(false)}
      />
    </div>
  );
};
