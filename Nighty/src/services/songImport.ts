import {
  completeMobileSongUpload,
  prepareMobileSongUpload,
  uploadSignedCloudinaryAsset,
} from './api';
import { downloadYoutubeMp3 } from './downloadEngine';
import type { Mp3DownloadResult } from './downloadEngine';
import type { ApiSong } from '../types/api';

export type SongImportStatus =
  | { state: 'idle'; message: string }
  | { state: 'pending'; message: string }
  | { state: 'downloaded'; message: string }
  | { state: 'failed'; message: string };

export type YoutubeSongImportResult =
  | { song: ApiSong; alreadySaved: true }
  | { song: ApiSong; alreadySaved: false; mp3Download: Mp3DownloadResult };

export type SongImportProgress = (message: string) => void;

export const importYoutubeSongToLibrary = async (
  libraryId: string,
  youtubeUrl: string,
  onProgress: SongImportProgress,
): Promise<YoutubeSongImportResult> => {
  onProgress('Preparing the song and requesting a signed upload.');
  const preparation = await prepareMobileSongUpload(libraryId, youtubeUrl);

  if (preparation.alreadySaved) {
    if (!preparation.song) {
      throw new Error('The API marked this song as already saved but returned no song.');
    }
    return { song: preparation.song, alreadySaved: true };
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

  onProgress('Downloading the MP3 from the phone’s local download service.');
  const mp3Download = await downloadYoutubeMp3(youtubeUrl);

  onProgress('Uploading the MP3 directly to Cloudinary.');
  await uploadSignedCloudinaryAsset(
    upload,
    mp3Download.fileUri,
    mp3Download.fileName,
    'Could not upload the MP3 to Cloudinary.',
  );

  onProgress('Verifying the upload and completing the song in NightWrapUp.');
  const song = await completeMobileSongUpload(preparation.songId);

  return { song, alreadySaved: false, mp3Download };
};
