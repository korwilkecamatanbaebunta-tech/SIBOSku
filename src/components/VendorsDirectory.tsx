import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BkuTransaction, VendorPartner } from '../types/bos';

interface VendorsDirectoryProps {
  vendors: VendorPartner[];
  transactions: BkuTransaction[];
  onCreateVendor: (payload: Omit<VendorPartner, 'id'>) => Promise<void>;
  onUpdateVendor: (
    vendorId: string,
    patch: Partial<Omit<VendorPartner, 'id'>>
  ) => Promise<void>;
  onDeleteVendor: (vendorId: string) => Promise<void>;
  onSyncFromBku: () => Promise<number>;
}

export const VendorsDirectory: React.FC<VendorsDirectoryProps> = ({
  vendors,
  transactions,
  onCreateVendor,
  onUpdateVendor,
  onDeleteVendor,
  onSyncFromBku,
}) => {
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingVendor, setEditingVendor] = useState<VendorPartner | null>(null);

  const [namaUsaha, setNamaUsaha] = useState('');
  const [namaPenerima, setNamaPenerima] = useState('');
  const [alamat, setAlamat] = useState('');
  const [npwp, setNpwp] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<VendorPartner | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredVendors = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? vendors.filter(
          (v) =>
            v.namaUsaha.toLowerCase().includes(q) ||
            v.namaPenerima.toLowerCase().includes(q) ||
            v.alamat.toLowerCase().includes(q) ||
            v.npwp.toLowerCase().includes(q)
        )
      : vendors;
    return [...list].sort((a, b) =>
      a.namaUsaha.localeCompare(b.namaUsaha, 'id-ID')
    );
  }, [vendors, search]);

  const openCreateModal = () => {
    setEditingVendor(null);
    setNamaUsaha('');
    setNamaPenerima('');
    setAlamat('');
    setNpwp('');
    setFormError(null);
    setShowModal(true);
  };

  const openEditModal = (vendor: VendorPartner) => {
    setEditingVendor(vendor);
    setNamaUsaha(vendor.namaUsaha);
    setNamaPenerima(vendor.namaPenerima);
    setAlamat(vendor.alamat);
    setNpwp(vendor.npwp === '-' ? '' : vendor.npwp);
    setFormError(null);
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!namaUsaha.trim() && !namaPenerima.trim()) {
      setFormError('Nama PT/CV/Toko atau Nama Penerima wajib diisi.');
      return;
    }

    const payload: Omit<VendorPartner, 'id'> = {
      namaUsaha: (namaUsaha.trim() || namaPenerima.trim()),
      namaPenerima: (namaPenerima.trim() || namaUsaha.trim()),
      alamat: alamat.trim() || '-',
      npwp: npwp.trim() || '-',
    };

    setSubmitting(true);
    try {
      if (editingVendor) {
        await onUpdateVendor(editingVendor.id, payload);
        setFeedback({
          type: 'success',
          message: `Data penyedia "${payload.namaUsaha}" berhasil diperbarui.`,
        });
      } else {
        await onCreateVendor(payload);
        setFeedback({
          type: 'success',
          message: `Penyedia "${payload.namaUsaha}" ditambahkan dan siap dipilih di menu Edit Transaksi BKU.`,
        });
      }
      setShowModal(false);
      setEditingVendor(null);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Gagal menyimpan data penyedia.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncBku = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      const addedCount = await onSyncFromBku();
      setFeedback({
        type: addedCount > 0 ? 'success' : 'info',
        message:
          addedCount > 0
            ? `${addedCount} penyedia/rekanan baru berhasil diambil dari transaksi BKU.`
            : 'Seluruh nama penerima dari transaksi BKU sudah terdaftar di daftar penyedia.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal menyinkronkan data penyedia dari BKU.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await onDeleteVendor(confirmDelete.id);
      setFeedback({
        type: 'info',
        message: `Data penyedia "${confirmDelete.namaUsaha}" telah dihapus.`,
      });
      setConfirmDelete(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Gagal menghapus data penyedia.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Intro & Action Toolbar */}
      <section className="relative overflow-hidden rounded-2xl border border-blue-100 bg-gradient-to-br from-white via-white to-[#edf5ff] p-5 shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="flex flex-col justify-between gap-4 border-b border-blue-100 pb-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100/80 text-[#0284e8]">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[#07265c] sm:text-lg">
                Daftar Penyedia Barang/Jasa, Rekanan &amp; Penerima
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#4a628a]">
                Simpan nama PT/CV/Toko, nama penerima, alamat, dan NPWP di sini agar langsung muncul
                sebagai pilihan pada menu <strong className="font-semibold text-[#07265c]">Edit Transaksi BKU</strong>.
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-200 bg-white px-3.5 py-1.5 font-mono text-xs font-bold tabular-nums text-[#055ac8] shadow-2xs whitespace-nowrap">
            {vendors.length} Rekanan Terdaftar
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0284e8]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari PT/CV/Toko, nama penerima, alamat, atau NPWP..."
              aria-label="Cari penyedia atau rekanan"
              className="w-72 rounded-full border border-blue-200 bg-white py-2 pr-4 pl-10 text-xs text-[#07265c] shadow-2xs focus:border-[#0284e8] focus:outline-none sm:w-80"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {transactions.length > 0 && (
              <button
                type="button"
                onClick={handleSyncBku}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-4 py-2 text-xs font-semibold text-[#07265c] shadow-2xs transition-colors hover:bg-sky-50 whitespace-nowrap disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5 text-[#0284e8]" />
                <span>{syncing ? 'Mengambil...' : 'Ambil dari Transaksi BKU'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0ea5e9] via-[#0284e8] to-[#0552b5] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(2,132,232,0.3)] transition-all hover:brightness-105 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Penyedia / Rekanan</span>
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : feedback.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-800'
                  : 'border-blue-100 bg-[#f4f8fd] text-[#0b2a5b]'
            }`}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Tutup pemberitahuan"
              className="rounded p-0.5 text-slate-500 hover:bg-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Vendors Directory Table */}
      <section className="overflow-hidden rounded-2xl border border-blue-100 bg-white shadow-[0_6px_22px_rgba(12,42,92,0.05)]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gradient-to-r from-[#0284e8] via-[#0566cc] to-[#044fa8] text-white">
              <tr>
                <th className="px-4 py-3.5 font-bold">Nama PT / CV / Toko</th>
                <th className="px-4 py-3.5 font-bold">Nama Penerima</th>
                <th className="px-4 py-3.5 font-bold">Alamat</th>
                <th className="px-4 py-3.5 font-bold">NPWP</th>
                <th className="px-4 py-3.5 text-right font-bold">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-50">
              {filteredVendors.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center">
                    <Building2 className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-2 text-sm font-medium text-slate-700">
                      {vendors.length === 0
                        ? 'Belum ada data penyedia/rekanan tersimpan'
                        : 'Tidak ada data yang sesuai pencarian'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {vendors.length === 0
                        ? 'Tambahkan PT/CV/Toko atau nama penerima baru untuk mempercepat pengisian Edit Transaksi BKU.'
                        : 'Coba ubah kata kunci pencarian Anda.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredVendors.map((v) => (
                  <tr key={v.id} className="hover:bg-sky-50/50 transition-colors">
                    <td className="px-4 py-3.5 align-top font-semibold text-[#07265c]">
                      {v.namaUsaha}
                    </td>
                    <td className="px-4 py-3.5 align-top text-slate-700">
                      {v.namaPenerima || '-'}
                    </td>
                    <td className="max-w-xs px-4 py-3.5 align-top text-slate-600">
                      {v.alamat || '-'}
                    </td>
                    <td className="px-4 py-3.5 align-top font-mono text-slate-700 whitespace-nowrap">
                      {v.npwp || '-'}
                    </td>
                    <td className="px-4 py-3.5 text-right align-top whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(v)}
                          aria-label={`Edit ${v.namaUsaha}`}
                          className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-white px-3.5 py-1.5 font-semibold text-[#055ac8] shadow-2xs hover:bg-sky-50"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(v)}
                          aria-label={`Hapus ${v.namaUsaha}`}
                          className="inline-flex items-center rounded-full border border-red-200 bg-red-50/70 p-1.5 text-red-600 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Add / Edit Vendor Modal */}
      {showModal && typeof document !== 'undefined' && createPortal(
        <div className="no-print fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-[#02153b]/55 p-4 backdrop-blur-[2px]">
          <div className="my-auto max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-blue-100 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-blue-100 px-6 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-[#07265c]">
                  {editingVendor
                    ? 'Edit Penyedia / Rekanan'
                    : 'Tambah Penyedia Barang/Jasa / Penerima'}
                </h3>
                <p className="text-xs text-slate-500">
                  Data ini akan tersedia sebagai pilihan di menu Edit Transaksi BKU.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setEditingVendor(null);
                }}
                aria-label="Tutup form penyedia"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-sky-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-6">
              <div>
                <label
                  htmlFor="vendor-nama-usaha"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Nama PT / CV / Toko / Penyedia
                </label>
                <input
                  id="vendor-nama-usaha"
                  type="text"
                  value={namaUsaha}
                  onChange={(e) => setNamaUsaha(e.target.value)}
                  placeholder="Contoh: Toko ATK Mitra Sekolah / CV Cerdas Mandiri"
                  className="w-full rounded-xl border border-blue-200 px-3 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="vendor-nama-penerima"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Nama Penerima / Penanggung Jawab
                </label>
                <input
                  id="vendor-nama-penerima"
                  type="text"
                  value={namaPenerima}
                  onChange={(e) => setNamaPenerima(e.target.value)}
                  placeholder="Contoh: Budi Santoso (atau samakan dengan nama toko/penerima honor)"
                  className="w-full rounded-xl border border-blue-200 px-3 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="vendor-alamat"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Alamat Lengkap
                </label>
                <textarea
                  id="vendor-alamat"
                  rows={2}
                  value={alamat}
                  onChange={(e) => setAlamat(e.target.value)}
                  placeholder="Contoh: Jl. Trans Sulawesi Km. 444, Kec. Baebunta, Kab. Luwu Utara"
                  className="w-full rounded-xl border border-blue-200 px-3 py-2 text-sm text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="vendor-npwp"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  NPWP (Opsional)
                </label>
                <input
                  id="vendor-npwp"
                  type="text"
                  value={npwp}
                  onChange={(e) => setNpwp(e.target.value)}
                  placeholder="Contoh: 01.234.567.8-001.000 (kosongkan atau isi - jika tidak ada)"
                  className="w-full rounded-xl border border-blue-200 px-3 py-2 font-mono text-xs text-[#07265c] focus:border-[#0284e8] focus:outline-none"
                />
              </div>

              {formError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-blue-100 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setEditingVendor(null);
                  }}
                  className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-full bg-gradient-to-r from-[#0284e8] to-[#064ab3] px-5 py-2 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-60"
                >
                  {submitting
                    ? 'Menyimpan...'
                    : editingVendor
                      ? 'Simpan Perubahan'
                      : 'Simpan Penyedia'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && typeof document !== 'undefined' && createPortal(
        <div className="no-print fixed inset-0 z-[80] flex items-center justify-center bg-[#02153b]/55 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl border border-blue-100 bg-white p-6 shadow-2xl">
            <h3 className="text-base font-bold text-[#07265c]">
              Hapus Penyedia {confirmDelete.namaUsaha}?
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#4a628a]">
              Data rekanan ini akan dihapus dari daftar pilihan. Transaksi BKU yang sudah ada tidak akan berubah.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                disabled={deleting}
                className="rounded-full border border-blue-200 bg-white px-4 py-2 text-xs font-medium text-[#0b2a5b] hover:bg-[#f4f8fd]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="rounded-full bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deleting ? 'Menghapus...' : 'Ya, Hapus'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
