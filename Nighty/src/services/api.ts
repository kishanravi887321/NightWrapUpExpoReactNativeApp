import * as SecureStore from 'expo-secure-store';
import { File } from 'expo-file-system';
import { ApiEnvelope, ApiLibrary, ApiSong, MobileLoginResponse } from '../types/api';

export const API_BASE_URL = 'https://apinightwrapup.ziax.online/api';

export type CloudinarySignedUpload = {
  uploadUrl: string;
  apiKey: string;
  timestamp: number;
  publicId: string;
  signature: string;
  resourceType?: string;
  format?: string;
};

export type MobileSongUploadPreparation = {
  songId: string;
  metadata: {
    youtubeVideoId?: string;
    title: string;
    channelName?: string;
    thumbnail?: string;
  };
  cloudinaryUpload: CloudinarySignedUpload;
  alreadySaved: boolean;
  song?: ApiSong;
};

const STORAGE_KEYS = {
  accessToken: 'nightwrapup_access_token',
  refreshToken: 'nightwrapup_refresh_token',
  userId: 'nightwrapup_user_id',
};

const readJson = async <T>(response: Response): Promise<T | null> => {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
};

const logApiPayload = (label: string, value: unknown) => {
  try {
    console.warn(`[NightWrapUp API] ${label}:`, JSON.stringify(value, null, 2));
  } catch {
    console.warn(`[NightWrapUp API] ${label}:`, value);
  }
};

export class ApiHttpError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
    this.name = 'ApiHttpError';
  }
}

export const saveSession = async (
  accessToken: string,
  refreshToken: string,
  userId?: string,
) => {
  await SecureStore.setItemAsync(STORAGE_KEYS.accessToken, accessToken);
  await SecureStore.setItemAsync(STORAGE_KEYS.refreshToken, refreshToken);
  if (userId) {
    await SecureStore.setItemAsync(STORAGE_KEYS.userId, userId);
  }
};

export const clearSession = async () => {
  await SecureStore.deleteItemAsync(STORAGE_KEYS.accessToken);
  await SecureStore.deleteItemAsync(STORAGE_KEYS.refreshToken);
  await SecureStore.deleteItemAsync(STORAGE_KEYS.userId);
};

export const getStoredToken = async () => SecureStore.getItemAsync(STORAGE_KEYS.accessToken);
export const getStoredRefreshToken = async () => SecureStore.getItemAsync(STORAGE_KEYS.refreshToken);
export const getStoredUserId = async () => SecureStore.getItemAsync(STORAGE_KEYS.userId);

export const refreshSession = async (): Promise<boolean> => {
  const refreshToken = await getStoredRefreshToken();

  if (!refreshToken) {
    return false;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/auth/mobile-refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    const payload = await readJson<ApiEnvelope<{ accessToken: string; refreshToken: string }>>(response);

    if (response.ok && payload?.success && payload.data?.accessToken && payload.data?.refreshToken) {
      await saveSession(payload.data.accessToken, payload.data.refreshToken);
      return true;
    }

    await clearSession();
    return false;
  } catch {
    await clearSession();
    return false;
  }
};

export const requestWithAuth = async <T>(
  path: string,
  options: RequestInit = {},
  logPayload = true,
): Promise<T> => {
  const execute = async (token?: string | null): Promise<Response> => {
    const headers = new Headers(options.headers ?? {});
    headers.set('Accept', 'application/json');

    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    if (options.body && !headers.has('Content-Type') && !(options.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }

    return fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  };

  let token = await getStoredToken();
  console.warn(`[NightWrapUp API] ${options.method ?? 'GET'} ${path}`);
  let response = await execute(token);

  if (response.status === 401) {
    const refreshed = await refreshSession();
    if (!refreshed) {
      throw new Error('Your mobile session expired. Please sign in again.');
    }
    token = await getStoredToken();
    response = await execute(token);
  }

  const payload = await readJson<T | ApiEnvelope<T> | T[]>(response);
  console.warn(`[NightWrapUp API] RESPONSE ${response.status} ${path}`);
  if (logPayload) {
    logApiPayload(`DATA ${path}`, payload);
  }

  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'message' in payload && typeof payload.message === 'string'
        ? payload.message
        : 'Request failed.';
    throw new ApiHttpError(message, response.status);
  }

  if (Array.isArray(payload)) {
    return payload as T;
  }

  if (payload && typeof payload === 'object' && 'success' in payload) {
    if ((payload as { success: boolean }).success === false) {
      throw new Error((payload as { message?: string }).message ?? 'Request failed.');
    }
    if ('data' in payload) {
      return (payload as ApiEnvelope<T>).data as T;
    }
  }

  return (payload as T) ?? ({} as T);
};

export const mobileLogin = async (email: string, secretKey: string): Promise<MobileLoginResponse> => {
  const response = await fetch(`${API_BASE_URL}/auth/mobile-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), secretKey }),
  });

  const payload = await readJson<ApiEnvelope<MobileLoginResponse>>(response);

  if (
    !response.ok ||
    !payload?.success ||
    !payload.data?.accessToken ||
    !payload.data?.refreshToken ||
    !payload.data?.user?.id
  ) {
    throw new Error(payload?.message ?? 'Mobile login failed.');
  }

  await saveSession(payload.data.accessToken, payload.data.refreshToken, payload.data.user.id);
  return payload.data;
};

export const fetchLibraries = async (): Promise<ApiLibrary[]> =>
  requestWithAuth<ApiLibrary[]>('/libraries');

export const createLibrary = async (name: string, description?: string): Promise<ApiLibrary> =>
  requestWithAuth<ApiLibrary>('/mobile/libraries', {
    method: 'POST',
    body: JSON.stringify({
      name: name.trim(),
      description: description?.trim() || undefined,
    }),
  });

export const fetchSongsForLibrary = async (libraryId: string): Promise<ApiSong[]> =>
  requestWithAuth<ApiSong[]>(`/libraries/${encodeURIComponent(libraryId)}/songs`);

export const saveSongToLibrary = async (libraryId: string, youtubeUrl: string): Promise<ApiSong> =>
  requestWithAuth<ApiSong>(`/libraries/${encodeURIComponent(libraryId)}/songs`, {
    method: 'PUT',
    body: JSON.stringify({ youtubeUrl: youtubeUrl.trim() }),
  });

export const prepareMobileSongUpload = async (
  libraryId: string,
  youtubeUrl: string,
): Promise<MobileSongUploadPreparation> =>
  requestWithAuth<MobileSongUploadPreparation>(
    `/mobile/libraries/${encodeURIComponent(libraryId)}/songs/upload`,
    {
      method: 'POST',
      body: JSON.stringify({ youtubeUrl: youtubeUrl.trim() }),
    },
    false,
  );

export const uploadSignedCloudinaryAsset = async (
  upload: CloudinarySignedUpload,
  fileUri: string,
  fileName: string,
  fallbackErrorMessage: string,
): Promise<void> => {
  const formData = new FormData();
  formData.append('file', new File(fileUri), fileName);
  formData.append('api_key', upload.apiKey);
  formData.append('timestamp', String(upload.timestamp));
  formData.append('public_id', upload.publicId);
  if (upload.format) {
    formData.append('format', upload.format);
  }
  formData.append('signature', upload.signature);

  const response = await fetch(upload.uploadUrl, {
    method: 'POST',
    body: formData,
  });
  const payload = await readJson<{
    public_id?: string;
    error?: { message?: string };
  }>(response);

  if (!response.ok) {
    throw new Error(
      payload?.error?.message ?? `${fallbackErrorMessage} (HTTP ${response.status}).`,
    );
  }
  if (payload?.public_id !== upload.publicId) {
    throw new Error('Cloudinary returned an unexpected public ID for the uploaded file.');
  }

  console.info('[Cloudinary] Signed upload completed', {
    status: response.status,
    publicId: upload.publicId,
  });
};

export const completeMobileSongUpload = async (songId: string): Promise<ApiSong> =>
  requestWithAuth<ApiSong>(
    `/mobile/songs/${encodeURIComponent(songId)}/audio-upload/complete`,
    { method: 'POST' },
  );

export const replaceSongAudio = async (
  songId: string,
  audioUri: string,
  durationSeconds: number,
): Promise<ApiSong> => {
  const upload = await requestWithAuth<CloudinarySignedUpload>(
    `/mobile/songs/${encodeURIComponent(songId)}/audio-upload`,
    { method: 'POST' },
    false,
  );
  await uploadSignedCloudinaryAsset(
    upload,
    audioUri,
    'trimmed.m4a',
    'Could not upload the trimmed audio to Cloudinary.',
  );

  return requestWithAuth<ApiSong>(`/mobile/songs/${encodeURIComponent(songId)}/audio`, {
    method: 'PUT',
    body: JSON.stringify({
      publicId: upload.publicId,
      duration: durationSeconds,
    }),
  });
};

export const deleteSongFromLibrary = async (
  songId: string,
  _libraryId?: string,
): Promise<{ songId: string; libraryId?: string; title?: string }> =>
  requestWithAuth<{ songId: string; libraryId?: string; title?: string }>(
    `/mobile/songs/${encodeURIComponent(songId)}`,
    {
      method: 'DELETE',
    },
  );

export const renameSongInLibrary = async (
  libraryId: string,
  songId: string,
  title: string,
): Promise<void> => {
  await requestWithAuth<unknown>(
    `/mobile/libraries/${encodeURIComponent(libraryId)}/songs/${encodeURIComponent(songId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ title: title.trim() }),
    },
  );
};
