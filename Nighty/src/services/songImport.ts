import { File } from 'expo-file-system';
import {
  ApiHttpError,
  completeMobileSongUpload,
  prepareMobileSongUpload,
  uploadSignedCloudinaryAsset,
} from './api';
import { downloadYoutubeMp3 } from './downloadEngine';
import {
  enqueueSongUpload,
  updateSongUploadQueueEntry,
} from './songUploadQueue';
import type { SongUploadQueueEntry } from './songUploadQueue';
import type { ApiSong } from '../types/api';

export type SongImportStatus =
  | { state: 'idle'; message: string }
  | { state: 'pending'; message: string }
  | { state: 'downloaded'; message: string }
  | { state: 'failed'; message: string };

export type YoutubeSongQueueResult =
  | { alreadySaved: true; song: ApiSong }
  | { alreadySaved: false; job: SongUploadQueueEntry };

export type SongImportProgress = (message: string) => void;

const refreshQueuedUpload = async (
  job: SongUploadQueueEntry,
): Promise<{ alreadySaved: true; song: ApiSong } | { alreadySaved: false; job: SongUploadQueueEntry }> => {
  const preparation = await prepareMobileSongUpload(job.libraryId, job.youtubeUrl);
  if (preparation.alreadySaved) {
    if (!preparation.song) {
      throw new Error('The API marked this song as already saved but returned no song.');
    }
    return { alreadySaved: true, song: preparation.song };
  }

  const upload = preparation.cloudinaryUpload;
  if (
    !preparation.songId ||
    !upload?.uploadUrl ||
    !upload.apiKey ||
    !upload.timestamp ||
    !upload.publicId ||
    !upload.signature
  ) {
    throw new Error('The API response is missing fresh signed upload details.');
  }

  const updatedJob = await updateSongUploadQueueEntry(job.id, {
    songId: preparation.songId,
    upload,
    stage: 'ready',
    status: 'queued',
    lastError: undefined,
  });
  return { alreadySaved: false, job: updatedJob };
};

export const prepareYoutubeSongUpload = async (
  ownerId: string,
  libraryId: string,
  youtubeUrl: string,
  onProgress: SongImportProgress,
): Promise<YoutubeSongQueueResult> => {
  onProgress('Preparing…');
  const preparation = await prepareMobileSongUpload(libraryId, youtubeUrl);

  if (preparation.alreadySaved) {
    if (!preparation.song) {
      throw new Error('The API marked this song as already saved but returned no song.');
    }
    return { alreadySaved: true, song: preparation.song };
  }

  const upload = preparation.cloudinaryUpload;
  if (
    !preparation.songId ||
    !upload?.uploadUrl ||
    !upload.apiKey ||
    !upload.timestamp ||
    !upload.publicId ||
    !upload.signature
  ) {
    throw new Error('The API response is missing signed upload details.');
  }

  onProgress('Downloading…');
  const mp3Download = await downloadYoutubeMp3(youtubeUrl);

  try {
    const job = await enqueueSongUpload({
      ownerId,
      libraryId,
      youtubeUrl,
      title: preparation.metadata.title,
      fileUri: mp3Download.fileUri,
      fileName: mp3Download.fileName,
      fileSize: mp3Download.size,
      songId: preparation.songId,
      upload,
    });
    return { alreadySaved: false, job };
  } catch (error) {
    try {
      const file = new File(mp3Download.fileUri);
      if (file.exists) {
        file.delete();
      }
    } catch (cleanupError) {
      console.warn('[Song upload queue] Could not remove an MP3 that was not queued.', cleanupError);
    }
    throw error;
  }
};

export const uploadQueuedSong = async (
  job: SongUploadQueueEntry,
  onProgress: SongImportProgress,
): Promise<ApiSong> => {
  let currentJob = job;

  if (currentJob.stage === 'uploading' || currentJob.stage === 'uploaded') {
    onProgress('Checking upload…');
    try {
      return await completeMobileSongUpload(currentJob.songId);
    } catch (error) {
      if (!(error instanceof ApiHttpError) || error.statusCode !== 409) {
        throw error;
      }

      const refreshed = await refreshQueuedUpload(currentJob);
      if (refreshed.alreadySaved) {
        return refreshed.song;
      }
      currentJob = refreshed.job;
    }
  }

  const mp3File = new File(currentJob.fileUri);
  if (!mp3File.exists) {
    throw new Error(`The queued MP3 file is missing: ${currentJob.fileName}`);
  }

  onProgress('Uploading…');
  await updateSongUploadQueueEntry(currentJob.id, {
    stage: 'uploading',
    status: 'queued',
    lastError: undefined,
  });

  try {
    await uploadSignedCloudinaryAsset(
      currentJob.upload,
      currentJob.fileUri,
      currentJob.fileName,
      'Could not upload the MP3 to Cloudinary.',
    );
  } catch (uploadError) {
    onProgress('Refreshing upload…');
    let refreshed: Awaited<ReturnType<typeof refreshQueuedUpload>>;
    try {
      refreshed = await refreshQueuedUpload(currentJob);
    } catch (refreshError) {
      const uploadMessage =
        uploadError instanceof Error ? uploadError.message : 'The Cloudinary upload failed.';
      const refreshMessage =
        refreshError instanceof Error ? refreshError.message : 'Could not refresh upload details.';
      throw new Error(`${uploadMessage} ${refreshMessage}`);
    }
    if (refreshed.alreadySaved) {
      return refreshed.song;
    }
    currentJob = refreshed.job;
    onProgress('Uploading…');
    await updateSongUploadQueueEntry(currentJob.id, {
      stage: 'uploading',
      status: 'queued',
      lastError: undefined,
    });
    try {
      await uploadSignedCloudinaryAsset(
        currentJob.upload,
        currentJob.fileUri,
        currentJob.fileName,
        'Could not upload the MP3 to Cloudinary.',
      );
    } catch (retryError) {
      throw new Error(
        retryError instanceof Error
          ? `Cloudinary upload retry failed: ${retryError.message}`
          : 'Cloudinary upload retry failed.',
      );
    }
  }

  await updateSongUploadQueueEntry(currentJob.id, {
    stage: 'uploaded',
    status: 'queued',
    lastError: undefined,
  });
  onProgress('Finishing…');
  return completeMobileSongUpload(currentJob.songId);
};
