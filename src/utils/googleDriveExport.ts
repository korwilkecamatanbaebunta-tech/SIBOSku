import type { FakturFormat, SpjDocumentPackage } from '../types/bos';
import { buildSpjPdf, type SpjDocType } from './pdfGenerator';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export interface DriveFileRecord {
  id: string;
  name: string;
  mimeType?: string;
  webViewLink?: string;
  webContentLink?: string;
  createdTime?: string;
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Sesi izin Google Drive telah berakhir. Silakan masuk kembali.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function parseDriveError(resp: Response): Promise<never> {
  if (resp.status === 401) {
    throw new DriveAuthExpiredError();
  }
  let message = `Permintaan Google Drive gagal (${resp.status}).`;
  try {
    const data = (await resp.json()) as {
      error?: { message?: string; status?: string };
    };
    if (data?.error?.message) {
      message = data.error.message;
    }
  } catch {
    // Keep generic HTTP error message
  }
  throw new Error(message);
}

export async function ensureDriveFolder(
  accessToken: string,
  folderName: string
): Promise<DriveFileRecord> {
  const cleanName = folderName.trim() || 'SIAP-BOSku Arsip SPJ';
  const q = `name = '${escapeDriveQueryValue(cleanName)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const searchParams = new URLSearchParams({
    q,
    fields: 'files(id,name,webViewLink)',
    spaces: 'drive',
    pageSize: '5',
  });

  const searchResp = await fetch(`${DRIVE_FILES_API}?${searchParams.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!searchResp.ok) {
    await parseDriveError(searchResp);
  }
  const searchData = (await searchResp.json()) as { files?: DriveFileRecord[] };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0];
  }

  const createResp = await fetch(
    `${DRIVE_FILES_API}?fields=id,name,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: cleanName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  if (!createResp.ok) {
    await parseDriveError(createResp);
  }
  return (await createResp.json()) as DriveFileRecord;
}

export async function findExistingFileInFolder(
  accessToken: string,
  fileName: string,
  folderId: string
): Promise<DriveFileRecord | null> {
  const q = `name = '${escapeDriveQueryValue(fileName)}' and '${escapeDriveQueryValue(folderId)}' in parents and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,webViewLink,createdTime)',
    spaces: 'drive',
    pageSize: '1',
  });
  const resp = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) {
    await parseDriveError(resp);
  }
  const data = (await resp.json()) as { files?: DriveFileRecord[] };
  return data.files?.[0] || null;
}

export async function uploadBlobToDrive(
  accessToken: string,
  options: {
    blob: Blob;
    fileName: string;
    mimeType: string;
    folderId: string;
    description?: string;
    overwriteFileId?: string;
  }
): Promise<DriveFileRecord> {
  const { blob, fileName, mimeType, folderId, description, overwriteFileId } = options;

  const metadata: Record<string, unknown> = overwriteFileId
    ? {
        name: fileName,
        mimeType,
        ...(description ? { description } : {}),
      }
    : {
        name: fileName,
        mimeType,
        parents: [folderId],
        ...(description ? { description } : {}),
      };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', blob, fileName);

  const url = overwriteFileId
    ? `${DRIVE_UPLOAD_API}/${encodeURIComponent(overwriteFileId)}?uploadType=multipart&fields=id,name,webViewLink,webContentLink,createdTime`
    : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,webViewLink,webContentLink,createdTime`;

  const resp = await fetch(url, {
    method: overwriteFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: form,
  });

  if (!resp.ok) {
    await parseDriveError(resp);
  }
  return (await resp.json()) as DriveFileRecord;
}

export async function buildSpjPdfForDrive(
  spj: SpjDocumentPackage,
  kind: SpjDocType,
  fakturFormat?: FakturFormat
): Promise<{ blob: Blob; base64: string; fileName: string }> {
  const { doc, base64, fileName } = await buildSpjPdf(
    spj,
    kind,
    fakturFormat ? { fakturFormat } : undefined
  );
  const blob = doc.output('blob');
  return { blob, base64, fileName };
}
