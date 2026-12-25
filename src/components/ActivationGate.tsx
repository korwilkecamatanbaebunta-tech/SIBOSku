import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Landmark,
  Lock,
  LogIn,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  extractNpsnFromCode,
  hashOfflinePassword,
  isValidNpsnFormat,
  normalizeNpsn,
  validatePasswordStrength,
  verifyOfflineActivationCode,
  verifyOfflinePassword,
  type RegisteredSchoolSummary,
  type StoredPasswordHash,
} from '../utils/offlineLicense';
import { AdminLicenseModal } from './AdminLicenseModal';

interface ActivationGateProps {
  mode?: 'activate' | 'login' | 'set_password';
  defaultNpsn?: string;
  defaultSchoolName?: string;
  expectedNpsn?: string;
  expectedSchoolName?: string;
  registeredSchools?: RegisteredSchoolSummary[];
  storedPasswordHash?: StoredPasswordHash;
  lockNotice?: string | null;
  useServerAuth?: boolean;
  onActivated: (license: {
    code: string;
    npsn: string;
    schoolName: string;
    expiresAt: string | null;
    passwordHash: StoredPasswordHash;
  }) => Promise<void> | void;
  onServerRegister?: (payload: {
    npsn: string;
    schoolName: string;
    password: string;
    code: string;
  }) => Promise<void>;
  onServerLogin?: (npsn: string, password: string) => Promise<void>;
  onOfflineLogin?: (npsn: string, password: string) => Promise<void> | void;
  onServerSetPassword?: (password: string) => Promise<void>;
  onLoginSuccess?: () => void;
  onSetLegacyPassword?: (passwordHash: StoredPasswordHash) => Promise<void> | void;
  onResetActivation?: () => void;
}

const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 15;
const REMEMBER_NPSN_KEY = 'siap_bosku_remembered_npsn';
const LOGO_SRC = '/assets/aistudio/Logo_SIAP-BOSku_dengan_Ikon_Laporan_Keuangan__1__051a2f7f.png';

function loadRememberedNpsn(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    return normalizeNpsn(window.localStorage.getItem(REMEMBER_NPSN_KEY) || '');
  } catch {
    return '';
  }
}

function saveRememberedNpsn(npsn: string, remember: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (remember && npsn) {
      window.localStorage.setItem(REMEMBER_NPSN_KEY, npsn);
    } else {
      window.localStorage.removeItem(REMEMBER_NPSN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export const ActivationGate: React.FC<ActivationGateProps> = ({
  mode = 'activate',
  defaultNpsn = '',
  defaultSchoolName = '',
  expectedNpsn = '',
  expectedSchoolName = '',
  registeredSchools = [],
  storedPasswordHash,
  lockNotice = null,
  useServerAuth = false,
  onActivated,
  onServerRegister,
  onServerLogin,
  onOfflineLogin,
  onServerSetPassword,
  onLoginSuccess,
  onSetLegacyPassword,
  onResetActivation,
}) => {
  const initialRemembered = useMemo(() => loadRememberedNpsn(), []);
  const [npsn, setNpsn] = useState(
    mode === 'activate'
      ? normalizeNpsn(defaultNpsn)
      : mode === 'set_password'
        ? normalizeNpsn(expectedNpsn)
        : initialRemembered
  );
  const [rememberMe, setRememberMe] = useState(Boolean(initialRemembered));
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
  const [selectedTab, setSelectedTab] = useState<'login' | 'activate'>(
    mode === 'activate' ? 'activate' : 'login'
  );

  const activeMode: 'activate' | 'login' | 'set_password' =
    mode === 'set_password' ? 'set_password' : selectedTab;

  useEffect(() => {
    setError(lockNotice);
    setPassword('');
    setConfirmPassword('');
    setConfirmReset(false);
    setCode('');
    if (mode === 'login') {
      setSelectedTab('login');
      const remembered = loadRememberedNpsn();
      setNpsn(remembered);
      setRememberMe(Boolean(remembered));
      setSchoolName('');
    } else if (mode === 'set_password') {
      setNpsn(normalizeNpsn(expectedNpsn));
      setSchoolName('');
    } else {
      setSelectedTab('activate');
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

  const switchToTab = (tab: 'login' | 'activate') => {
    if (tab === selectedTab) return;
    setError(tab === 'login' ? lockNotice : null);
    setPassword('');
    setConfirmPassword('');
    setCode('');
    setConfirmReset(false);
    if (tab === 'activate') {
      setNpsn('');
      setSchoolName('');
    } else {
      const remembered = loadRememberedNpsn();
      setNpsn(remembered);
      setRememberMe(Boolean(remembered));
      setSchoolName('');
    }
    setSelectedTab(tab);
  };

  const handleCodeChange = (value: string) => {
    setCode(value);
    setError(null);
    if (!npsn.trim()) {
      const detectedNpsn = extractNpsnFromCode(value);
      if (detectedNpsn && isValidNpsnFormat(detectedNpsn)) {
        setNpsn(detectedNpsn);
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
      setError('Masukkan kode registrasi yang diterbitkan untuk sekolah Anda.');
      return;
    }

    setVerifying(true);
    try {
      saveRememberedNpsn(cleanNpsn, true);
      if (useServerAuth && onServerRegister) {
        await onServerRegister({
          npsn: cleanNpsn,
          schoolName: cleanSchoolName,
          password,
          code: code.trim(),
        });
        return;
      }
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
        err instanceof Error ? err.message : 'Gagal memverifikasi kode registrasi.'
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
      if (useServerAuth && onServerSetPassword) {
        await onServerSetPassword(password);
        return;
      }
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

    if (mode === 'activate') {
      setError('Belum ada sekolah terdaftar. Silakan lengkapi tab Registrasi terlebih dahulu.');
      return;
    }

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
      if (useServerAuth && onServerLogin) {
        try {
          await onServerLogin(cleanNpsn, password);
          saveRememberedNpsn(cleanNpsn, rememberMe);
          setFailedAttempts(0);
          setPassword('');
        } catch (err) {
          setError(err instanceof Error ? err.message : 'NPSN sekolah atau password tidak sesuai.');
        }
        return;
      }

      if (onOfflineLogin) {
        try {
          await onOfflineLogin(cleanNpsn, password);
          saveRememberedNpsn(cleanNpsn, rememberMe);
          setFailedAttempts(0);
          setPassword('');
        } catch (err) {
          const nextFail = failedAttempts + 1;
          setFailedAttempts(nextFail);
          if (nextFail >= MAX_LOGIN_ATTEMPTS) {
            setLockoutUntil(Date.now() + LOCKOUT_SECONDS * 1000);
            setFailedAttempts(0);
            setError(
              `Terlalu banyak percobaan gagal. Login dikunci sementara selama ${LOCKOUT_SECONDS} detik.`
            );
          } else {
            setError(
              err instanceof Error ? err.message : 'NPSN sekolah atau password tidak sesuai.'
            );
          }
        }
        return;
      }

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

      saveRememberedNpsn(cleanNpsn, rememberMe);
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
    <p className="mt-1 text-[10.5px] leading-snug text-[#4a628a]">
      Minimal 8 karakter: huruf kapital, huruf kecil, angka, dan karakter unik (misal: @, #, !, $).
    </p>
  );

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-gradient-to-br from-[#dff3ff] via-[#b8e2ff] to-[#68b8ff]">
      {/* Sweeping Multi-layer Wave Background */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <svg
          viewBox="0 0 1440 900"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          className="h-full w-full"
        >
          <defs>
            <linearGradient id="bgSkyWaveTop" x1="0" y1="0" x2="1440" y2="500" gradientUnits="userSpaceOnUse">
              <stop stopColor="#4cc3ff" stopOpacity="0.45" />
              <stop offset="0.55" stopColor="#0a7cff" stopOpacity="0.88" />
              <stop offset="1" stopColor="#033b9b" />
            </linearGradient>
            <linearGradient id="bgDeepRight" x1="880" y1="100" x2="1440" y2="900" gradientUnits="userSpaceOnUse">
              <stop stopColor="#0055cc" />
              <stop offset="1" stopColor="#012060" />
            </linearGradient>
            <linearGradient id="bgCyanRibbon" x1="0" y1="220" x2="480" y2="820" gradientUnits="userSpaceOnUse">
              <stop stopColor="#35c3ff" />
              <stop offset="1" stopColor="#0461d9" />
            </linearGradient>
            <linearGradient id="bgBottomRibbon" x1="0" y1="740" x2="1440" y2="900" gradientUnits="userSpaceOnUse">
              <stop stopColor="#65d0ff" />
              <stop offset="0.5" stopColor="#0c84f5" />
              <stop offset="1" stopColor="#0448b5" />
            </linearGradient>
          </defs>

          {/* Upper sweeping wave from center-top to right */}
          <path
            d="M420 -20C580 120 790 -10 1050 40C1250 78 1370 10 1460 0V900H880C820 560 720 340 500 180C410 115 390 40 420 -20Z"
            fill="url(#bgSkyWaveTop)"
          />
          <path
            d="M1040 0C1150 180 1280 280 1460 220V900H980C1060 660 1180 460 1040 0Z"
            fill="url(#bgDeepRight)"
          />
          {/* Left sweeping ribbon */}
          <path
            d="M-40 160C90 120 200 220 300 320C430 450 380 710 220 860H-40V160Z"
            fill="url(#bgCyanRibbon)"
            opacity="0.92"
          />
          <path
            d="M-40 240C110 210 220 320 330 450C400 535 340 730 160 880H-40V240Z"
            fill="#0645ad"
            opacity="0.58"
          />
          {/* Right cyan accent ribbons */}
          <path
            d="M1460 390C1320 430 1260 540 1230 680C1210 770 1150 830 1090 880H1460V390Z"
            fill="#32c0ff"
            opacity="0.88"
          />
          <path
            d="M1460 510C1350 540 1300 620 1280 730C1270 790 1230 845 1190 880H1460V510Z"
            fill="#0083ff"
            opacity="0.9"
          />
          {/* Bottom horizon wave */}
          <path
            d="M-20 790C240 725 460 815 760 770C1040 728 1240 780 1460 735V900H-20V790Z"
            fill="url(#bgBottomRibbon)"
          />
          {/* Crisp white highlight wave on left bottom */}
          <path
            d="M-20 815C220 760 440 845 720 810C960 780 1200 840 1460 790V900H-20V815Z"
            fill="#9bd8ff"
            opacity="0.35"
          />
        </svg>
      </div>

      {/* Subtle Modern School Building Silhouette (Bottom-Left) */}
      <div
        className="pointer-events-none fixed bottom-10 left-0 z-0 hidden w-72 select-none lg:block"
        aria-hidden="true"
      >
        <svg viewBox="0 0 320 260" fill="none" className="w-full drop-shadow-md">
          {/* Lawn */}
          <ellipse cx="140" cy="240" rx="180" ry="30" fill="#22c55e" />
          <ellipse cx="120" cy="246" rx="150" ry="20" fill="#16a34a" opacity="0.65" />
          {/* Main Building */}
          <rect x="30" y="110" width="165" height="122" rx="4" fill="#eef6ff" />
          <rect x="195" y="128" width="60" height="104" rx="3" fill="#dcebff" />
          {/* Blue Hip Roofs */}
          <path d="M18 112L112 68L206 112H18Z" fill="#1d6fd6" />
          <path d="M58 88L112 52L166 88H58Z" fill="#0d4fa8" />
          <path d="M192 130L225 104L266 130H192Z" fill="#1d6fd6" />
          {/* Windows Row 1 */}
          <rect x="46" y="126" width="22" height="28" rx="3" fill="#0c4a8a" />
          <rect x="78" y="126" width="22" height="28" rx="3" fill="#0c4a8a" />
          <rect x="122" y="126" width="22" height="28" rx="3" fill="#0c4a8a" />
          <rect x="154" y="126" width="22" height="28" rx="3" fill="#0c4a8a" />
          {/* Windows Row 2 */}
          <rect x="46" y="168" width="22" height="28" rx="3" fill="#0c4a8a" />
          <rect x="78" y="168" width="22" height="28" rx="3" fill="#0c4a8a" />
          <rect x="122" y="168" width="22" height="28" rx="3" fill="#0c4a8a" />
          <rect x="154" y="168" width="22" height="28" rx="3" fill="#0c4a8a" />
          {/* Center Entrance */}
          <rect x="103" y="182" width="18" height="50" rx="2" fill="#0a3875" />
          <path d="M98 176L112 166L126 176H98Z" fill="#2563eb" />
          {/* Right Wing Windows */}
          <rect x="208" y="142" width="16" height="22" rx="2" fill="#1e5fa8" />
          <rect x="231" y="142" width="16" height="22" rx="2" fill="#1e5fa8" />
          <rect x="208" y="178" width="16" height="22" rx="2" fill="#1e5fa8" />
          <rect x="231" y="178" width="16" height="22" rx="2" fill="#1e5fa8" />
          {/* Trees */}
          <rect x="24" y="198" width="7" height="36" fill="#7c4a21" />
          <circle cx="27" cy="186" r="22" fill="#16a34a" />
          <circle cx="17" cy="180" r="14" fill="#22c55e" />
          <rect x="196" y="206" width="6" height="28" fill="#7c4a21" />
          <circle cx="199" cy="196" r="17" fill="#15803d" />
          <circle cx="206" cy="192" r="11" fill="#22c55e" />
          <rect x="260" y="210" width="6" height="24" fill="#7c4a21" />
          <circle cx="263" cy="200" r="15" fill="#16a34a" />
        </svg>
      </div>

      {/* Top-Left Brand Logo */}
      <header className="relative z-10 flex items-center justify-between px-5 pt-4 pb-2 sm:px-8 sm:pt-5">
        <div className="inline-flex items-center rounded-2xl border border-white/80 bg-white/95 px-3.5 py-2 shadow-lg backdrop-blur-xs">
          <img
            src={LOGO_SRC}
            alt="Logo SIAP-BOSku"
            className="h-9 w-auto object-contain sm:h-11"
          />
        </div>
      </header>

      {/* Main Centered Split Card */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-4 pb-16 sm:px-6 sm:py-6 sm:pb-20">
        <div className="grid w-full max-w-[920px] overflow-hidden rounded-[26px] border-2 border-white/90 bg-white shadow-[0_24px_64px_rgba(1,32,96,0.34)] md:grid-cols-12">
          {/* Left Blue Welcome Panel */}
          <div className="relative flex flex-col justify-between overflow-hidden bg-gradient-to-br from-[#064ec2] via-[#043b9f] to-[#02246a] px-7 pt-10 pb-0 text-center text-white md:col-span-6 md:px-9 md:pt-12">
            {/* Subtle Curve Accents inside Left Panel */}
            <svg
              viewBox="0 0 420 520"
              fill="none"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
            >
              <circle cx="380" cy="40" r="170" fill="#1d85ff" />
              <path
                d="M-30 330C90 280 220 350 440 270V540H-30V330Z"
                fill="#0b67e5"
              />
            </svg>

            <div className="relative z-10">
              <h1 className="font-display text-3xl font-extrabold tracking-tight text-white drop-shadow-xs sm:text-[34px]">
                Selamat Datang!
              </h1>
              <p className="mx-auto mt-3 max-w-xs text-sm leading-relaxed font-medium text-blue-50/95 sm:text-[15px]">
                Sistem Informasi Administrasi &amp;
                <br />
                Pelaporan Dokumen SPJ Dana BOS Sekolah
              </p>

              {/* Horizontal Hairline with Golden Pill Bar */}
              <div className="my-5 flex items-center justify-center gap-2">
                <span className="h-[1px] w-16 bg-white/35 sm:w-20" />
                <span className="h-2 w-12 rounded-full bg-[#facc15] shadow-xs" />
                <span className="h-[1px] w-16 bg-white/35 sm:w-20" />
              </div>

              <p className="mx-auto max-w-xs text-xs leading-relaxed text-blue-100/90 sm:text-[13px]">
                Mendukung pengelolaan dana BOS secara transparan, akuntabel, dan tepat sasaran.
              </p>

              {expectedSchoolName && activeMode !== 'activate' && (
                <div className="mx-auto mt-4 inline-flex max-w-full items-center gap-2 rounded-full border border-white/25 bg-white/12 px-4 py-1.5 text-xs font-semibold text-white backdrop-blur-xs">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-[#facc15]" />
                  <span className="truncate">{expectedSchoolName}</span>
                </div>
              )}
            </div>

            {/* Desk Illustration: Books + Laptop (with real logo) + Pencil Cup */}
            <div className="relative z-10 mx-auto mt-6 w-full max-w-[330px] pt-2">
              <div className="relative mx-auto flex items-end justify-center pb-3">
                {/* Stacked Books (Left) */}
                <div className="relative z-20 -mr-5 mb-1 flex flex-col items-start">
                  <div className="h-6 w-20 rounded-l-md rounded-r-sm bg-gradient-to-b from-[#ef4444] to-[#dc2626] p-0.5 shadow-md">
                    <div className="ml-2 h-full rounded-l-sm border-y-2 border-white/90 bg-[#fff7ed]" />
                  </div>
                  <div className="mt-0.5 h-6 w-24 rounded-l-md rounded-r-sm bg-gradient-to-b from-[#22c55e] to-[#15803d] p-0.5 shadow-md">
                    <div className="ml-2 h-full rounded-l-sm border-y-2 border-white/90 bg-[#f0fdf4]" />
                  </div>
                </div>

                {/* Laptop Frame with Real Logo */}
                <div className="relative z-10 flex flex-col items-center">
                  <div className="flex h-28 w-44 -rotate-[4deg] items-center justify-center rounded-t-xl border-[5px] border-[#e2e8f0] bg-gradient-to-br from-white via-[#f8fbff] to-[#e0f2fe] p-3 shadow-xl sm:h-32 sm:w-48">
                    <img
                      src={LOGO_SRC}
                      alt="SIAP-BOSku"
                      className="max-h-16 w-auto object-contain"
                    />
                  </div>
                  <div className="h-3.5 w-52 -rotate-[2deg] rounded-b-xl bg-gradient-to-b from-[#f1f5f9] to-[#94a3b8] shadow-md sm:w-56" />
                </div>

                {/* Pencil Cup (Right) */}
                <div className="relative z-20 -ml-5 mb-1 flex flex-col items-center">
                  <div className="flex items-end justify-center gap-0.5 -mb-1">
                    <span className="h-8 w-2 -rotate-12 rounded-t-full bg-[#3b82f6] shadow-xs" />
                    <span className="h-10 w-2 -rotate-3 rounded-t-full bg-[#facc15] shadow-xs" />
                    <span className="h-9 w-2 rotate-6 rounded-t-full bg-[#ef4444] shadow-xs" />
                    <span className="h-7 w-2 rotate-12 rounded-t-full bg-[#22c55e] shadow-xs" />
                  </div>
                  <div className="h-11 w-11 rounded-b-lg rounded-t-sm border-t-2 border-blue-100 bg-gradient-to-b from-white to-[#cbd5e1] shadow-md" />
                </div>
              </div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="flex flex-col justify-center bg-white px-6 py-6 sm:px-8 sm:py-7 md:col-span-6">
            {/* Segmented Tabs: Login | Registrasi */}
            {mode !== 'set_password' && (
              <div className="mb-5 grid grid-cols-2 overflow-hidden rounded-xl border border-blue-100 bg-[#edf3fb] p-0.5">
                <button
                  type="button"
                  onClick={() => switchToTab('login')}
                  className={`inline-flex items-center justify-center gap-2 rounded-[10px] py-2.5 text-sm font-bold transition-all ${
                    activeMode === 'login'
                      ? 'bg-gradient-to-r from-[#008cff] to-[#0057e0] text-white shadow-sm'
                      : 'text-[#0a54b8] hover:bg-white/60'
                  }`}
                >
                  <LogIn className="h-4 w-4" />
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => switchToTab('activate')}
                  className={`inline-flex items-center justify-center gap-2 rounded-[10px] py-2.5 text-sm font-bold transition-all ${
                    activeMode === 'activate'
                      ? 'bg-gradient-to-r from-[#008cff] to-[#0057e0] text-white shadow-sm'
                      : 'text-[#0a54b8] hover:bg-white/60'
                  }`}
                >
                  <UserPlus className="h-4 w-4" />
                  Registrasi
                </button>
              </div>
            )}

            {/* LOGIN FORM */}
            {activeMode === 'login' && (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                {mode === 'activate' && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-[#0b3d85]">
                    Belum ada sekolah terdaftar di perangkat/server ini. Silakan buka tab{' '}
                    <button
                      type="button"
                      onClick={() => switchToTab('activate')}
                      className="font-bold underline hover:text-[#0057e0]"
                    >
                      Registrasi
                    </button>{' '}
                    untuk pendaftaran awal.
                  </div>
                )}

                {registeredSchools.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#4a628a]">
                      Sekolah terdaftar ({registeredSchools.length}):
                    </p>
                    <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pr-0.5">
                      {registeredSchools.map((s) => {
                        const isSelected = normalizeNpsn(npsn) === normalizeNpsn(s.npsn);
                        return (
                          <button
                            key={s.npsn}
                            type="button"
                            onClick={() => {
                              setNpsn(normalizeNpsn(s.npsn));
                              setError(null);
                            }}
                            title={`${s.schoolName} (${s.npsn})`}
                            className={`inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-left text-[11px] transition-colors ${
                              isSelected
                                ? 'border-[#0066e6] bg-sky-50 font-bold text-[#0055d8]'
                                : 'border-slate-200 bg-white font-medium text-[#1e3a66] hover:border-sky-300 hover:bg-sky-50/50'
                            }`}
                          >
                            <span className="font-mono text-[10.5px] opacity-80">{s.npsn}</span>
                            <span className="max-w-[130px] truncate">{s.schoolName}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="login-npsn"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <Landmark className="h-3.5 w-3.5 text-[#0066e6]" />
                    NPSN Sekolah (8 Digit)
                  </label>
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
                    placeholder="Masukkan NPSN Sekolah..."
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] px-3.5 py-2.5 font-mono text-sm text-[#07265c] placeholder:font-sans placeholder:text-slate-400 focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <Lock className="h-3.5 w-3.5 text-[#0066e6]" />
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError(null);
                      }}
                      placeholder="Masukkan Password..."
                      className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] py-2.5 pr-11 pl-3.5 text-sm text-[#07265c] placeholder:text-slate-400 focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-sky-50 hover:text-[#07265c]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-[#1e3a66]">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#0066e6] focus:ring-[#0066e6]"
                    />
                    <span>Ingat saya di perangkat ini</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setConfirmReset((prev) => !prev)}
                    className="font-semibold text-[#0066e6] hover:underline"
                  >
                    Lupa Password?
                  </button>
                </div>

                {confirmReset && (
                  <div className="rounded-xl border border-blue-200 bg-[#f4f8fd] p-3 text-xs text-[#334e7b]">
                    <p>
                      Untuk mengatur ulang password, lakukan registrasi ulang menggunakan{' '}
                      <strong>Kode Registrasi resmi</strong> sekolah Anda.
                    </p>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const targetNpsn = normalizeNpsn(npsn);
                          setConfirmReset(false);
                          setSelectedTab('activate');
                          setNpsn(targetNpsn);
                          setSchoolName('');
                          setPassword('');
                          setConfirmPassword('');
                          setCode('');
                          setError(null);
                        }}
                        className="rounded-lg bg-[#062a6f] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#083892]"
                      >
                        Registrasi Ulang
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-[#0b2a5b] hover:bg-sky-50"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}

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
                  disabled={verifying || cooldownLeft > 0}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#008cff] to-[#0055d8] px-4 py-2.5 text-sm font-extrabold tracking-wide text-white shadow-[0_6px_18px_rgba(0,102,230,0.3)] transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-50"
                >
                  <LogIn className="h-4 w-4" />
                  {cooldownLeft > 0
                    ? `TUNGGU ${cooldownLeft} DETIK...`
                    : verifying
                      ? 'MEMERIKSA...'
                      : 'MASUK'}
                </button>

                <div className="flex items-center gap-3 text-[11px] font-medium text-slate-400">
                  <span className="h-px flex-1 bg-slate-200" />
                  <span>atau</span>
                  <span className="h-px flex-1 bg-slate-200" />
                </div>

                <button
                  type="button"
                  onClick={() => switchToTab('activate')}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#3b82f6] bg-white px-4 py-2.5 text-xs font-bold text-[#0066e6] transition-colors hover:bg-sky-50"
                >
                  <UserPlus className="h-4 w-4" />
                  Daftar &amp; Aktifkan Aplikasi
                </button>
              </form>
            )}

            {/* SET LEGACY PASSWORD FORM */}
            {activeMode === 'set_password' && (
              <form onSubmit={handleSetLegacyPasswordSubmit} className="space-y-3.5">
                <div className="mb-1">
                  <h2 className="text-base font-extrabold text-[#07265c]">
                    Buat Password Keamanan Aplikasi
                  </h2>
                  <p className="mt-0.5 text-xs text-[#4a628a]">
                    Lisensi NPSN <strong className="font-mono">{expectedNpsn}</strong> sudah aktif.
                    Buat password untuk login berikutnya.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="setup-password"
                    className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <Lock className="h-3.5 w-3.5 text-[#0066e6]" />
                    Password Masuk Baru
                  </label>
                  <div className="relative">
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
                      className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] py-2 pr-10 pl-3.5 text-sm text-[#07265c] focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-sky-50 hover:text-[#07265c]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {renderPasswordNote()}
                </div>

                <div>
                  <label
                    htmlFor="setup-password-confirm"
                    className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <Lock className="h-3.5 w-3.5 text-[#0066e6]" />
                    Konfirmasi Password
                  </label>
                  <div className="relative">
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
                      className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] py-2 pr-10 pl-3.5 text-sm text-[#07265c] focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi password' : 'Lihat konfirmasi password'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-sky-50 hover:text-[#07265c]"
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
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
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#008cff] to-[#0055d8] px-4 py-2.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(0,102,230,0.3)] hover:brightness-105 disabled:opacity-50"
                >
                  <ShieldCheck className="h-4 w-4" />
                  {verifying ? 'Menyimpan Password...' : 'Simpan Password & Masuk'}
                </button>
              </form>
            )}

            {/* REGISTRATION FORM */}
            {activeMode === 'activate' && (
              <form onSubmit={handleActivateSubmit} className="space-y-3">
                {registeredSchools.length > 0 && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] leading-snug text-[#0b3d85]">
                    Mendaftarkan NPSN baru akan menambahkan akun sekolah terpisah tanpa mengubah data{' '}
                    <strong>{registeredSchools.length} sekolah</strong> yang sudah terdaftar.
                  </div>
                )}
                <div>
                  <label
                    htmlFor="act-npsn"
                    className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <Landmark className="h-3.5 w-3.5 text-[#0066e6]" />
                    NPSN Sekolah (8 Digit)
                  </label>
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
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] px-3.5 py-2 font-mono text-sm text-[#07265c] placeholder:font-sans placeholder:text-slate-400 focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="act-school-name"
                    className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <Building2 className="h-3.5 w-3.5 text-[#0066e6]" />
                    Nama Sekolah
                  </label>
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
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] px-3.5 py-2 text-sm text-[#07265c] placeholder:text-slate-400 focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="act-password"
                    className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <Lock className="h-3.5 w-3.5 text-[#0066e6]" />
                    Password Masuk Aplikasi
                  </label>
                  <div className="relative">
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
                      className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] py-2 pr-10 pl-3.5 text-sm text-[#07265c] placeholder:text-slate-400 focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-sky-50 hover:text-[#07265c]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {renderPasswordNote()}
                </div>

                <div>
                  <label
                    htmlFor="act-password-confirm"
                    className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <Lock className="h-3.5 w-3.5 text-[#0066e6]" />
                    Konfirmasi Password
                  </label>
                  <div className="relative">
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
                      className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] py-2 pr-10 pl-3.5 text-sm text-[#07265c] placeholder:text-slate-400 focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={showConfirmPassword ? 'Sembunyikan konfirmasi password' : 'Lihat konfirmasi password'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-sky-50 hover:text-[#07265c]"
                    >
                      {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="act-code"
                    className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#07265c]"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-[#0066e6]" />
                    Kode Registrasi
                  </label>
                  <input
                    id="act-code"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={code}
                    onChange={(e) => handleCodeChange(e.target.value)}
                    placeholder="Contoh: 40307113-7K4M9X2P"
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fbff] px-3.5 py-2 font-mono text-sm tracking-wide text-[#07265c] placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#0077ff] focus:bg-white focus:ring-2 focus:ring-sky-100 focus:outline-none"
                  />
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
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#008cff] to-[#0055d8] px-4 py-2.5 text-sm font-bold text-white shadow-[0_6px_18px_rgba(0,102,230,0.3)] transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  {verifying ? 'Memverifikasi Kode...' : 'Daftar & Aktifkan Aplikasi'}
                </button>

                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={() => setAdminOpen(true)}
                    className="text-[11px] font-medium text-[#4a628a] underline-offset-2 hover:text-[#0066e6] hover:underline"
                  >
                    Panel Pembuat Kode Registrasi (Pemilik)
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>

      {/* Full-width Bottom Navy Footer Bar */}
      <footer className="relative z-20 flex w-full flex-wrap items-center justify-between gap-2 bg-[#022a72] px-5 py-2.5 text-xs text-white sm:px-8">
        <div className="hidden w-20 sm:block" aria-hidden="true" />
        <div className="flex flex-1 items-center justify-center gap-2 text-center">
          <Info className="h-4 w-4 shrink-0 text-sky-200" />
          <p className="text-[11.5px] sm:text-xs">
            <strong className="font-bold">SIAP-BOSku</strong>{' '}
            <span className="text-blue-200/80">|</span> Sistem Informasi Administrasi &amp;
            Pelaporan Dokumen SPJ Dana BOS Sekolah
          </p>
        </div>
        <div className="flex w-auto items-center justify-end gap-1.5 text-[11.5px] font-semibold text-white/95 sm:w-28">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#4ade80]" />
          <span>Versi 2026.1</span>
        </div>
      </footer>

      <AdminLicenseModal
        open={adminOpen}
        defaultNpsn={npsn}
        onClose={() => setAdminOpen(false)}
      />
    </div>
  );
};
