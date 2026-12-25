import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  MessageSquareShare,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  generateOfflineActivationCode,
  generateShortRegistrationCode,
  isValidNpsnFormat,
  normalizeNpsn,
  unlockIssuerSigningKey,
} from '../utils/offlineLicense';
import { formatTanggalIndonesia } from '../utils/bosLogic';

interface AdminLicenseModalProps {
  open: boolean;
  defaultNpsn?: string;
  onClose: () => void;
}

interface GeneratedEntry {
  npsn: string;
  namaSekolah: string;
  expiresAt: string | null;
  code: string;
  createdAt: string;
}

export const AdminLicenseModal: React.FC<AdminLicenseModalProps> = ({
  open,
  defaultNpsn = '',
  onClose,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [signingKey, setSigningKey] = useState<CryptoKey | null>(null);

  const [targetNpsn, setTargetNpsn] = useState(normalizeNpsn(defaultNpsn));
  const [namaSekolah, setNamaSekolah] = useState('');
  const [expiryMode, setExpiryMode] = useState<'perm' | 'date'>('perm');
  const [expiryDate, setExpiryDate] = useState('2026-12-31');
  const [codeFormat, setCodeFormat] = useState<'short' | 'full'>('short');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [history, setHistory] = useState<GeneratedEntry[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlocking(true);
    setUnlockError(null);
    try {
      const key = await unlockIssuerSigningKey(passphrase);
      setSigningKey(key);
      setPassphrase('');
    } catch (err) {
      setUnlockError(
        err instanceof Error ? err.message : 'Kata sandi Master Admin tidak valid.'
      );
    } finally {
      setUnlocking(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signingKey) return;
    setGenError(null);

    const cleanNpsn = normalizeNpsn(targetNpsn);
    if (!isValidNpsnFormat(cleanNpsn)) {
      setGenError('NPSN harus terdiri dari tepat 8 digit angka.');
      return;
    }

    if (expiryMode === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      setGenError('Pilih tanggal kedaluwarsa yang valid.');
      return;
    }

    setGenerating(true);
    try {
      const exp = expiryMode === 'date' ? expiryDate : null;
      const code =
        codeFormat === 'short'
          ? await generateShortRegistrationCode({
              npsn: cleanNpsn,
              expiresAt: exp,
            })
          : await generateOfflineActivationCode({
              npsn: cleanNpsn,
              expiresAt: exp,
              privateKey: signingKey,
            });
      setHistory((prev) => [
        {
          npsn: cleanNpsn,
          namaSekolah: namaSekolah.trim(),
          expiresAt: exp,
          code,
          createdAt: new Date().toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        },
        ...prev,
      ]);
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : 'Gagal membuat kode aktivasi.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const buildWhatsappText = (entry: GeneratedEntry) => {
    const sekolahLine = entry.namaSekolah
      ? `Sekolah : ${entry.namaSekolah}\n`
      : '';
    const masaLine = entry.expiresAt
      ? `Berlaku s.d. : ${formatTanggalIndonesia(entry.expiresAt)}`
      : 'Masa Aktif : Permanen (Selamanya)';
    return (
      `*KODE REGISTRASI APLIKASI SIAP-BOSku*\n` +
      `${sekolahLine}` +
      `NPSN Terkunci : ${entry.npsn}\n` +
      `${masaLine}\n\n` +
      `Kode Registrasi :\n` +
      `${entry.code}\n\n` +
      `_Masukkan NPSN, Nama Sekolah, buat Password, lalu masukkan Kode Registrasi di atas pada halaman awal aplikasi._`
    );
  };

  const handleClose = () => {
    setSigningKey(null);
    setPassphrase('');
    setUnlockError(null);
    setGenError(null);
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-license-title"
      className="no-print fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#02153b]/60 p-4 backdrop-blur-[2px]"
    >
      <div className="my-auto max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-blue-100 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-blue-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-[#0284e8]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="admin-license-title"
                className="text-sm font-bold text-[#07265c]"
              >
                Panel Pembuat Kode Aktivasi (Pemilik)
              </h2>
              <p className="text-xs text-[#4a628a]">
                Terbitkan kode lisensi offline yang terkunci ke NPSN sekolah
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup panel pembuat kode"
            className="rounded-lg p-1.5 text-[#4a628a] hover:bg-[#f4f8fd] hover:text-[#07265c]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6">
          {!signingKey ? (
            <form onSubmit={handleUnlock} className="space-y-4">
              <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] p-4 text-xs leading-relaxed text-[#4a628a]">
                Masukkan <strong className="text-[#07265c]">Kata Sandi Master Admin</strong> untuk membuka
                kunci tanda tangan digital penerbit kode aktivasi. Tanpa kata
                sandi ini, siapa pun tidak dapat membuat kode yang sah.
              </div>

              <div>
                <label
                  htmlFor="admin-master-pass"
                  className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]"
                >
                  Kata Sandi Master Admin
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#4a628a]" />
                  <input
                    id="admin-master-pass"
                    type="password"
                    value={passphrase}
                    onChange={(e) => {
                      setPassphrase(e.target.value);
                      setUnlockError(null);
                    }}
                    placeholder="Masukkan kata sandi master pemilik..."
                    autoFocus
                    className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] py-2.5 pr-3 pl-9 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {unlockError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {unlockError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleClose}
                  className="rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-medium text-[#0b2a5b] hover:bg-[#f4f8fd]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={unlocking || !passphrase.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {unlocking ? 'Membuka Kunci...' : 'Buka Generator Kode'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              <form onSubmit={handleGenerate} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="gen-npsn"
                      className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
                    >
                      NPSN Sekolah Penerima (8 Digit)
                    </label>
                    <input
                      id="gen-npsn"
                      type="text"
                      inputMode="numeric"
                      maxLength={8}
                      value={targetNpsn}
                      onChange={(e) => {
                        setTargetNpsn(e.target.value.replace(/\D+/g, ''));
                        setGenError(null);
                      }}
                      placeholder="Contoh: 40307113"
                      className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 font-mono text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="gen-school"
                      className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
                    >
                      Nama Sekolah (Opsional, u/ Catatan)
                    </label>
                    <input
                      id="gen-school"
                      type="text"
                      value={namaSekolah}
                      onChange={(e) => setNamaSekolah(e.target.value)}
                      placeholder="Contoh: SDN 001 Harapan"
                      className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                      Masa Berlaku Kode
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setExpiryMode('perm')}
                        className={`flex-1 rounded-full border px-3 py-2 text-xs font-semibold transition-colors ${
                          expiryMode === 'perm'
                            ? 'border-[#0284e8] bg-sky-50 text-[#055ac8]'
                            : 'border-blue-200 bg-white text-[#4a628a] hover:bg-[#f4f8fd]'
                        }`}
                      >
                        Permanen
                      </button>
                      <button
                        type="button"
                        onClick={() => setExpiryMode('date')}
                        className={`flex-1 rounded-full border px-3 py-2 text-xs font-semibold transition-colors ${
                          expiryMode === 'date'
                            ? 'border-[#0284e8] bg-sky-50 text-[#055ac8]'
                            : 'border-blue-200 bg-white text-[#4a628a] hover:bg-[#f4f8fd]'
                        }`}
                      >
                        Batas Tanggal
                      </button>
                    </div>
                  </div>

                  {expiryMode === 'date' && (
                    <div>
                      <label
                        htmlFor="gen-exp-date"
                        className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
                      >
                        Berlaku Hingga Tanggal
                      </label>
                      <input
                        id="gen-exp-date"
                        type="date"
                        value={expiryDate}
                        onChange={(e) => setExpiryDate(e.target.value)}
                        className="w-full rounded-xl border border-blue-200 bg-[#f8fbff] px-3 py-2 font-mono text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#0b2a5b]">
                    Format Kode
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setCodeFormat('short')}
                      className={`flex-1 rounded-full border px-3 py-2 text-xs font-semibold transition-colors ${
                        codeFormat === 'short'
                          ? 'border-[#0284e8] bg-sky-50 text-[#055ac8]'
                          : 'border-blue-200 bg-white text-[#4a628a] hover:bg-[#f4f8fd]'
                      }`}
                    >
                      Ringkas (Contoh: NPSN-XXXXXXXX)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeFormat('full')}
                      className={`flex-1 rounded-full border px-3 py-2 text-xs font-semibold transition-colors ${
                        codeFormat === 'full'
                          ? 'border-[#0284e8] bg-sky-50 text-[#055ac8]'
                          : 'border-blue-200 bg-white text-[#4a628a] hover:bg-[#f4f8fd]'
                      }`}
                    >
                      Panjang (ECDSA Digital)
                    </button>
                  </div>
                </div>

                {genError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                    {genError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={generating}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {generating ? 'Membuat Kode...' : 'Buat Kode Registrasi NPSN'}
                </button>
              </form>

              {history.length > 0 && (
                <div className="space-y-3 border-t border-blue-100 pt-4">
                  <h3 className="text-xs font-bold tracking-wide text-[#0b2a5b] uppercase">
                    Kode Registrasi Dibuat ({history.length})
                  </h3>
                  <div className="space-y-3">
                    {history.map((item, idx) => {
                      const codeId = `code-${idx}`;
                      const waId = `wa-${idx}`;
                      const isShort = item.code.length <= 32;
                      return (
                        <div
                          key={`${item.npsn}-${idx}`}
                          className="rounded-2xl border border-sky-200 bg-[#f4f8fd] p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#07265c]">
                              NPSN <span className="font-mono">{item.npsn}</span>
                              {item.namaSekolah ? ` · ${item.namaSekolah}` : ''}
                            </span>
                            <span className="font-mono text-[11px] text-[#4a628a]">
                              {item.expiresAt
                                ? `s.d. ${formatTanggalIndonesia(item.expiresAt)}`
                                : 'Permanen'}
                            </span>
                          </div>
                          <div
                            className={`mt-2 rounded-xl border border-blue-100 bg-white p-2.5 font-mono text-[#07265c] select-all ${
                              isShort
                                ? 'text-center text-base font-bold tracking-wider'
                                : 'text-[11px] break-all'
                            }`}
                          >
                            {item.code}
                          </div>
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => copyText(item.code, codeId)}
                              className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3.5 py-1.5 text-xs font-medium text-[#0b2a5b] hover:bg-sky-50"
                            >
                              {copiedId === codeId ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#0f8f79]" />
                                  Kode Disalin
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  Salin Kode
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => copyText(buildWhatsappText(item), waId)}
                              className="inline-flex items-center gap-1.5 rounded-full bg-[#062a6f] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#083892]"
                            >
                              {copiedId === waId ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                                  Pesan WA Disalin
                                </>
                              ) : (
                                <>
                                  <MessageSquareShare className="h-3.5 w-3.5" />
                                  Salin Pesan WhatsApp
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
