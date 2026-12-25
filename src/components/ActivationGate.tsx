import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  RotateCcw,
  School,
  ShieldCheck,
} from 'lucide-react';
import {
  hashOfflinePassword,
  isValidNpsnFormat,
  normalizeNpsn,
  parseActivationCode,
  validatePasswordStrength,
  verifyOfflineActivationCode,
  verifyOfflinePassword,
  type StoredPasswordHash,
} from '../utils/offlineLicense';
import { AdminLicenseModal } from './AdminLicenseModal';

interface ActivationGateProps {
  mode?: 'activate' | 'login' | 'set_password';
  defaultNpsn?: string;
  defaultSchoolName?: string;
  expectedNpsn?: string;
  expectedSchoolName?: string;
  storedPasswordHash?: StoredPasswordHash;
  lockNotice?: string | null;
  onActivated: (license: {
    code: string;
    npsn: string;
    schoolName: string;
    expiresAt: string | null;
    passwordHash: StoredPasswordHash;
  }) => Promise<void> | void;
  onLoginSuccess?: () => void;
  onSetLegacyPassword?: (passwordHash: StoredPasswordHash) => Promise<void> | void;
  onResetActivation?: () => void;
}

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 15;

export const ActivationGate: React.FC<ActivationGateProps> = ({
  mode = 'activate',
  defaultNpsn = '',
  defaultSchoolName = '',
  expectedNpsn = '',
  expectedSchoolName = '',
  storedPasswordHash,
  lockNotice = null,
  onActivated,
  onLoginSuccess,
  onSetLegacyPassword,
  onResetActivation,
}) => {
  const [npsn, setNpsn] = useState(
    mode === 'activate'
      ? normalizeNpsn(defaultNpsn)
      : mode === 'set_password'
        ? normalizeNpsn(expectedNpsn)
        : ''
  );
  const [schoolName, setSchoolName] = useState(
    mode === 'activate' ? defaultSchoolName : ''
  );
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(lockNotice);
  const [adminOpen, setAdminOpen] = useState(false);

  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setError(lockNotice);
    setPassword('');
    setConfirmPassword('');
    setConfirmReset(false);
    if (mode === 'login') {
      setNpsn('');
      setSchoolName('');
    } else if (mode === 'set_password') {
      setNpsn(normalizeNpsn(expectedNpsn));
      setSchoolName('');
    } else {
      setNpsn(normalizeNpsn(defaultNpsn));
      setSchoolName(defaultSchoolName);
    }
  }, [mode, defaultNpsn, defaultSchoolName, expectedNpsn, lockNotice]);

  useEffect(() => {
    if (!lockoutUntil) {
      setCooldownLeft(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setCooldownLeft(rem);
      if (rem <= 0) {
        setLockoutUntil(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [lockoutUntil]);

  const strength = useMemo(() => validatePasswordStrength(password), [password]);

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

  const handleActivateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanNpsn = normalizeNpsn(npsn);
    if (!isValidNpsnFormat(cleanNpsn)) {
      setError('Masukkan NPSN sekolah yang valid (8 digit angka).');
      return;
    }

    const cleanSchoolName = schoolName.trim();
    if (!cleanSchoolName) {
      setError('Masukkan nama sekolah Anda.');
      return;
    }

    if (!strength.valid) {
      setError(strength.message || 'Password belum memenuhi kriteria keamanan.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Konfirmasi password tidak cocok dengan password yang dibuat.');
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
      const passwordHash = await hashOfflinePassword(password);
      await onActivated({
        code: result.code,
        npsn: result.npsn,
        schoolName: cleanSchoolName,
        expiresAt: result.expiresAt,
        passwordHash,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal memverifikasi kode aktivasi.'
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleSetLegacyPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!strength.valid) {
      setError(strength.message || 'Password belum memenuhi kriteria keamanan.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Konfirmasi password tidak cocok dengan password yang dibuat.');
      return;
    }

    setVerifying(true);
    try {
      const passwordHash = await hashOfflinePassword(password);
      await onSetLegacyPassword?.(passwordHash);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan password.');
    } finally {
      setVerifying(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (cooldownLeft > 0) {
      setError(`Terlalu banyak percobaan gagal. Silakan tunggu ${cooldownLeft} detik lagi.`);
      return;
    }

    const cleanNpsn = normalizeNpsn(npsn);
    if (!isValidNpsnFormat(cleanNpsn)) {
      setError('Masukkan NPSN sekolah terdaftar (8 digit angka).');
      return;
    }

    if (!password) {
      setError('Masukkan password masuk aplikasi.');
      return;
    }

    setVerifying(true);
    try {
      const npsnMatch = cleanNpsn === normalizeNpsn(expectedNpsn);
      const passMatch = await verifyOfflinePassword(password, storedPasswordHash);

      if (!npsnMatch || !passMatch) {
        const nextFail = failedAttempts + 1;
        setFailedAttempts(nextFail);
        if (nextFail >= MAX_LOGIN_ATTEMPTS) {
          setLockoutUntil(Date.now() + LOCKOUT_SECONDS * 1000);
          setFailedAttempts(0);
          setError(
            `Terlalu banyak percobaan gagal. Login dikunci sementara selama ${LOCKOUT_SECONDS} detik.`
          );
        } else {
          setError('NPSN sekolah atau password tidak sesuai.');
        }
        return;
      }

      setFailedAttempts(0);
      setPassword('');
      onLoginSuccess?.();
    } catch {
      setError('Gagal memverifikasi kredensial masuk.');
    } finally {
      setVerifying(false);
    }
  };

  const renderPasswordNote = () => (
    <p className="mt-1.5 text-[11px] leading-relaxed text-[#4a628a]">
      Catatan: Password minimal 8 karakter, terdiri dari karakter unik (seperti @, #, !, $), huruf kapital, huruf kecil, dan angka.
    </p>
  );

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-[#07327e] via-[#04235e] to-[#02153b] px-4 py-6">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-blue-200/30 bg-white shadow-2xl">
        <div className="border-b border-blue-100 bg-[#f4f8fd] px-6 py-4 text-center">
          <div className="mx-auto mb-2.5 flex h-14 w-36 items-center justify-center rounded-2xl border border-blue-100 bg-white px-3 py-1.5 shadow-xs">
            <img
              src="/assets/aistudio/Logo_SIAP-BOSku_dengan_Ikon_Laporan_Keuangan__1__051a2f7f.png"
              alt="Logo SIAP-BOSku"
              className="h-11 w-auto object-contain"
            />
          </div>
          <h1 className="font-display text-lg font-extrabold text-[#07265c]">
            {mode === 'login'
              ? 'Masuk Aplikasi SIAP-BOSku'
              : mode === 'set_password'
                ? 'Buat Password Keamanan Aplikasi'
                : 'Registrasi & Aktivasi SIAP-BOSku'}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-[#4a628a]">
            {mode === 'login' ? (
              <>
                {expectedSchoolName ? (
                  <>
                    Sekolah terdaftar: <strong className="text-[#07265c]">{expectedSchoolName}</strong>
                    <br />
                  </>
                ) : null}
                Masukkan <strong>NPSN sekolah terdaftar</strong> dan <strong>password</strong>{' '}
                yang dibuat saat registrasi untuk membuka aplikasi.
              </>
            ) : mode === 'set_password' ? (
              <>
                Lisensi NPSN <strong className="font-mono">{expectedNpsn}</strong>
                {expectedSchoolName ? (
                  <>
                    {' '}
                    ({expectedSchoolName})
                  </>
                ) : null}{' '}
                sudah aktif. Buat password keamanan untuk login berikutnya.
              </>
            ) : (
              <>
                Pendaftaran awal untuk pengguna baru. Lengkapi <strong>NPSN</strong>,{' '}
                <strong>Nama Sekolah</strong>, buat <strong>Password</strong>, lalu masukkan{' '}
                <strong>Kode Aktivasi</strong>.
              </>
            )}
          </p>
        </div>

        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4 p-6">
            <div>
              <label
                htmlFor="login-npsn"
                className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]"
              >
                NPSN Sekolah Terdaftar (8 Digit)
              </label>
              <div className="relative">
                <School className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0284e8]" />
                <input
                  id="login-npsn"
                  type="text"
                  inputMode="numeric"
                  autoComplete="username"
                  maxLength={8}
                  value={npsn}
                  onChange={(e) => {
                    setNpsn(e.target.value.replace(/\D+/g, ''));
                    setError(null);
                  }}
                  placeholder="Masukkan 8 digit NPSN sekolah"
                  className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2.5 pr-4 pl-10 font-mono text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0284e8]" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Masukkan password aplikasi"
                  className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2.5 pr-11 pl-10 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#4a628a] hover:bg-sky-50 hover:text-[#07265c]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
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
              disabled={verifying || cooldownLeft > 0}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:brightness-105 disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" />
              {cooldownLeft > 0
                ? `Tunggu ${cooldownLeft} detik...`
                : verifying
                  ? 'Memeriksa Kredensial...'
                  : 'Masuk ke Aplikasi'}
            </button>

            <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#4a628a]">
              <div className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0f8f79]" />
                <span>
                  Akses aplikasi terkunci untuk melindungi data BKU, RAPBS, dan dokumen SPJ sekolah Anda.
                </span>
              </div>
            </div>
          </form>
        )}

        {mode === 'set_password' && (
          <form onSubmit={handleSetLegacyPasswordSubmit} className="space-y-4 p-6">
            <div>
              <label
                htmlFor="setup-password"
                className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]"
              >
                Password Masuk Baru
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0284e8]" />
                <input
                  id="setup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Contoh: BosSekolah@2026"
                  className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2.5 pr-11 pl-10 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#4a628a] hover:bg-sky-50 hover:text-[#07265c]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {renderPasswordNote()}
            </div>

            <div>
              <label
                htmlFor="setup-password-confirm"
                className="mb-1.5 block text-xs font-semibold text-[#0b2a5b]"
              >
                Konfirmasi Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0284e8]" />
                <input
                  id="setup-password-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Ketik ulang password yang sama"
                  className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2.5 pr-11 pl-10 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi password' : 'Lihat konfirmasi password'}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#4a628a] hover:bg-sky-50 hover:text-[#07265c]"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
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
              {verifying ? 'Menyimpan Password...' : 'Simpan Password & Masuk'}
            </button>
          </form>
        )}

        {mode === 'activate' && (
          <form onSubmit={handleActivateSubmit} className="space-y-3.5 p-5 sm:p-6">
            <div>
              <label
                htmlFor="act-npsn"
                className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
              >
                NPSN Sekolah (8 Digit)
              </label>
              <div className="relative">
                <School className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#4a628a]" />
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
                  className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2 pr-4 pl-10 font-mono text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="act-school-name"
                className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
              >
                Nama Sekolah
              </label>
              <div className="relative">
                <Building2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#4a628a]" />
                <input
                  id="act-school-name"
                  type="text"
                  autoComplete="organization"
                  value={schoolName}
                  onChange={(e) => {
                    setSchoolName(e.target.value);
                    setError(null);
                  }}
                  placeholder="Contoh: UPT SD Negeri 029 Bentenna"
                  className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2 pr-4 pl-10 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="act-password"
                className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
              >
                Password Masuk Aplikasi
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0284e8]" />
                <input
                  id="act-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Contoh: BosSekolah@2026"
                  className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2 pr-11 pl-10 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#4a628a] hover:bg-sky-50 hover:text-[#07265c]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {renderPasswordNote()}
            </div>

            <div>
              <label
                htmlFor="act-password-confirm"
                className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
              >
                Konfirmasi Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0284e8]" />
                <input
                  id="act-password-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder="Ketik ulang password yang sama"
                  className="w-full rounded-full border border-blue-200 bg-[#f8fbff] py-2 pr-11 pl-10 text-sm text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi password' : 'Lihat konfirmasi password'}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#4a628a] hover:bg-sky-50 hover:text-[#07265c]"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="act-code"
                className="mb-1 block text-xs font-semibold text-[#0b2a5b]"
              >
                Kode Aktivasi Sekolah
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-[#4a628a]" />
                <textarea
                  id="act-code"
                  rows={2}
                  value={code}
                  onChange={(e) => handleCodeChange(e.target.value)}
                  placeholder="Tempel kode aktivasi di sini (SIBOS-XXXXXXXX-...)"
                  className="w-full rounded-2xl border border-blue-200 bg-[#f8fbff] py-2 pr-3 pl-10 font-mono text-xs leading-relaxed text-[#07265c] focus:border-[#0284e8] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-700"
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
              {verifying ? 'Memverifikasi Lisensi...' : 'Daftar & Aktifkan Aplikasi'}
            </button>

            <div className="rounded-xl border border-blue-100 bg-[#f4f8fd] px-3.5 py-2 text-[11px] leading-relaxed text-[#4a628a]">
              <div className="flex items-start gap-2">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0284e8]" />
                <span>
                  Verifikasi berjalan <strong>100% offline</strong> di perangkat ini.
                  Setelah aktif, login berikutnya menggunakan NPSN dan password yang Anda daftarkan.
                </span>
              </div>
            </div>
          </form>
        )}

        <div className="border-t border-blue-100 bg-[#f4f8fd] px-6 py-3 text-center">
          {mode === 'login' ? (
            !confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4a628a] underline-offset-2 hover:text-[#0284e8] hover:underline"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Lupa Password / Aktivasi Ulang Lisensi
              </button>
            ) : (
              <div className="space-y-2 text-xs">
                <p className="text-[#4a628a]">
                  Reset aktivasi memerlukan <strong>Kode Aktivasi resmi</strong> untuk mendaftar ulang.
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmReset(false);
                      onResetActivation?.();
                    }}
                    className="rounded-full bg-[#062a6f] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#083892]"
                  >
                    Ya, Aktivasi Ulang
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="rounded-full border border-blue-200 bg-white px-3.5 py-1.5 text-xs font-medium text-[#0b2a5b] hover:bg-sky-50"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )
          ) : (
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="text-xs font-medium text-[#4a628a] underline-offset-2 hover:text-[#0284e8] hover:underline"
            >
              Panel Pembuat Kode Aktivasi (Pemilik)
            </button>
          )}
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
