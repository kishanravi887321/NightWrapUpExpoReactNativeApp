import * as SecureStore from 'expo-secure-store';
import { fetch as expoFetch } from 'expo/fetch';
import { Directory, File, Paths } from 'expo-file-system';

export const DOWNLOAD_ENGINE_URL = 'http://127.0.0.1:53781';
const API_KEY_STORAGE_KEY = 'nightwrapup_download_engine_api_key';

export const storeDownloadEngineApiKey = async (apiKey: string): Promise<void> => {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Enter the download service API key.');
  }

  await SecureStore.setItemAsync(API_KEY_STORAGE_KEY, trimmedKey);
};

export const hasStoredDownloadEngineApiKey = async (): Promise<boolean> =>
  Boolean(await SecureStore.getItemAsync(API_KEY_STORAGE_KEY));

export const removeStoredDownloadEngineApiKey = async (): Promise<void> => {
  await SecureStore.deleteItemAsync(API_KEY_STORAGE_KEY);
};

export const checkDownloadEngineHealth = async (): Promise<boolean> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch(`${DOWNLOAD_ENGINE_URL}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      return false;
    }

    const payload: unknown = await response.json();
    return (
      typeof payload === 'object' &&
      payload !== null &&
      'status' in payload &&
      payload.status === 'ok'
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
};

const readErrorMessage = async (response: Response): Promise<string> => {
  try {
    const payload: unknown = await response.json();
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'message' in payload &&
      typeof payload.message === 'string'
    ) {
      return payload.message;
    }
  } catch {
    // The documented error response is JSON, but malformed responses still include the HTTP status.
  }

  return `The download service returned HTTP ${response.status}.`;
};

export type Mp3DownloadResult = {
  statusCode: number;
  fileName: string;
  fileUri: string;
  size: number;
};

export const downloadYoutubeMp3 = async (youtubeUrl: string): Promise<Mp3DownloadResult> => {
  const apiKey = await SecureStore.getItemAsync(API_KEY_STORAGE_KEY);
  if (!apiKey) {
    throw new Error('Save the download service API key in Settings before downloading.');
  }

  console.info('[Download engine] POST /mp3', { url: youtubeUrl });
  const response = await expoFetch(`${DOWNLOAD_ENGINE_URL}/mp3`, {
    method: 'POST',
    headers: {
      Accept: 'audio/mpeg, application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ url: youtubeUrl, api_key: apiKey }),
  });

  if (!response.ok) {
    const message = await readErrorMessage(response);
    console.error('[Download engine] /mp3 failed', {
      status: response.status,
      message,
    });
    throw new Error(`HTTP ${response.status}: ${message}`);
  }

  const contentType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'audio/mpeg') {
    throw new Error(
      `Expected an audio/mpeg response, received ${contentType ?? 'an unknown content type'}.`,
    );
  }

  const body = response.body;
  if (!body) {
    throw new Error('The download service did not provide a stream for the MP3 file.');
  }

  const downloadsDirectory = new Directory(Paths.document, 'engine-downloads');
  downloadsDirectory.create({ idempotent: true });
  const fileName = `youtube-audio-${Date.now()}.mp3`;
  const file = new File(downloadsDirectory, fileName);
  file.create({ overwrite: true });

  const reader = body.getReader();
  const writer = file.writableStream().getWriter();
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      await writer.write(value);
      size += value.byteLength;
    }
    await writer.close();
  } catch (error) {
    try {
      await reader.cancel(error);
    } catch (cleanupError) {
      console.warn('[Download engine] Could not cancel the incomplete MP3 stream.', cleanupError);
    }
    try {
      await writer.abort(error);
    } catch (cleanupError) {
      console.warn('[Download engine] Could not close the incomplete MP3 file.', cleanupError);
    }
    try {
      if (file.exists) {
        file.delete();
      }
    } catch (cleanupError) {
      console.warn('[Download engine] Could not remove the incomplete MP3 file.', cleanupError);
    }
    throw error;
  }
  if (size === 0) {
    if (file.exists) {
      file.delete();
    }
    throw new Error('The download service returned an empty MP3 file.');
  }

  console.info('[Download engine] MP3 saved', {
    status: response.status,
    contentType,
    fileName,
    size,
  });

  return {
    statusCode: response.status,
    fileName,
    fileUri: file.uri,
    size,
  };
};
