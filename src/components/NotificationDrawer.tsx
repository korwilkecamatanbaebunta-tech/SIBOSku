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
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/30 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Pusat Notifikasi & Aktivitas"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Riwayat Aktivitas &amp; Notifikasi
            </h2>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  wsConnected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {wsConnected ? 'WebSocket Aktif · Pembaruan Langsung' : 'Menghubungkan ulang...'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel notifikasi"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-2.5 text-xs">
          <span className="font-medium text-slate-600 tabular-nums">
            {unreadCount} belum dibaca
          </span>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              Tandai semua dibaca
            </button>
          )}
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-12 text-center">
              <Bell className="h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">Belum ada notifikasi</p>
              <p className="mt-1 text-xs text-slate-500">
                Riwayat impor BKU/RAPBS dan pembuatan paket dokumen SPJ akan muncul di sini.
              </p>
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNotification(n)}
                className={`w-full px-5 py-4 text-left transition-colors hover:bg-slate-50 ${
                  !n.read ? 'bg-teal-50/40' : 'bg-white'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5">{NOTIF_ICON[n.status]}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{n.judul}</p>
                      {!n.read && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-teal-600" />
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">{n.pesan}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      <span className="font-mono font-medium text-slate-700">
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
