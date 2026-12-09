import React from 'react';
import { Bell, CheckCheck, CheckCircle2, Clock, FileText, AlertTriangle, X } from 'lucide-react';
import type { SpjStatus, VerificationNotification } from '../types/bos';

interface NotificationDrawerProps {
  open: boolean;
  notifications: VerificationNotification[];
  wsConnected: boolean;
  onClose: () => void;
  onMarkAllRead: () => void;
  onSelectNotification: (notif: VerificationNotification) => void;
}

const NOTIF_ICON: Record<SpjStatus, React.ReactNode> = {
  terverifikasi: <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />,
  menunggu_verifikasi: <Clock className="h-4 w-4 text-amber-600 shrink-0" />,
  perlu_revisi: <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />,
  draft: <FileText className="h-4 w-4 text-slate-500 shrink-0" />,
};

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  open,
  notifications,
  wsConnected,
  onClose,
  onMarkAllRead,
  onSelectNotification,
}) => {
  if (!open) return null;

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#02153b]/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Pusat Notifikasi & Aktivitas"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-blue-100 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-blue-100 px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-[#07265c]">
              Riwayat Aktivitas &amp; Notifikasi
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#4a628a]">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  wsConnected ? 'bg-[#0f8f79]' : 'bg-amber-500'
                }`}
              />
              {wsConnected ? 'WebSocket Aktif · Pembaruan Langsung' : 'Menghubungkan ulang...'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel notifikasi"
            className="rounded-lg p-1.5 text-[#4a628a] hover:bg-[#f4f8fd] hover:text-[#07265c]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-blue-100 bg-[#f4f8fd] px-5 py-2.5 text-xs">
          <span className="font-semibold text-[#0b2a5b] tabular-nums">
            {unreadCount} belum dibaca
          </span>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 font-semibold text-[#0284e8] hover:text-[#064ab3]"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Tandai semua dibaca
            </button>
          )}
        </div>

        <div className="flex-1 divide-y divide-blue-50 overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Bell className="h-9 w-9 text-blue-200" />
              <p className="mt-3 text-sm font-semibold text-[#07265c]">Belum ada notifikasi</p>
              <p className="mt-1 text-xs text-[#4a628a]">
                Riwayat impor BKU/RAPBS dan pembuatan paket dokumen SPJ akan muncul di sini.
              </p>
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNotification(n)}
                className={`w-full px-5 py-4 text-left transition-colors hover:bg-[#f8fbff] ${
                  !n.read ? 'bg-sky-50/60' : 'bg-white'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5">{NOTIF_ICON[n.status]}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#07265c]">{n.judul}</p>
                      {!n.read && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#0284e8]" />
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#4a628a]">{n.pesan}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#4a628a]">
                      <span className="font-mono font-semibold text-[#0b2a5b]">
                        {n.nomorKuitansi}
                      </span>
                      <span>·</span>
                      <span>{n.actorName}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {new Date(n.createdAt).toLocaleString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
