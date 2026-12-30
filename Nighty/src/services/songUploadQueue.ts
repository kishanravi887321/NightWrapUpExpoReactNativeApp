import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import type { CloudinarySignedUpload } from './api';

export type SongUploadQueueEntry = {
  id: string;
  ownerId: string;
  libraryId: string;
  youtubeUrl: string;
  title?: string;
  fileUri: string;
  fileName: string;
  fileSize: number;
  songId: string;
  upload: CloudinarySignedUpload;
  status: 'queued' | 'failed';
  stage: 'ready' | 'uploading' | 'uploaded';
  createdAt: string;
  lastError?: string;
};

type NewSongUploadQueueEntry = Omit<
  SongUploadQueueEntry,
  'id' | 'status' | 'stage' | 'createdAt' | 'lastError'
>;

const queueDirectory =
  Platform.OS === 'web' ? null : new Directory(Paths.document, 'song-upload-queue');
const queueFile = queueDirectory ? new File(queueDirectory, 'queue.json') : null;
let queueOperations = Promise.resolve();

const requireQueueFiles = () => {
  if (!queueDirectory || !queueFile) {
    throw new Error('Persistent song uploads are only available on native devices.');
  }
  return { directory: queueDirectory, file: queueFile };
};

const withQueueLock = async <T>(operation: () => Promise<T>): Promise<T> => {
  const previousOperation = queueOperations;
  let releaseOperation = () => {};
  queueOperations = new Promise<void>((resolve) => {
    releaseOperation = resolve;
  });
  await previousOperation;

  try {
    return await operation();
  } finally {
    releaseOperation();
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isSignedUpload = (value: unknown): value is CloudinarySignedUpload =>
  isRecord(value) &&
  typeof value.uploadUrl === 'string' &&
  typeof value.apiKey === 'string' &&
  typeof value.timestamp === 'number' &&
  typeof value.publicId === 'string' &&
  typeof value.signature === 'string';

const isQueueEntry = (value: unknown): value is SongUploadQueueEntry =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.ownerId === 'string' &&
  typeof value.libraryId === 'string' &&
  typeof value.youtubeUrl === 'string' &&
  (value.title === undefined || typeof value.title === 'string') &&
  typeof value.fileUri === 'string' &&
  typeof value.fileName === 'string' &&
  typeof value.fileSize === 'number' &&
  typeof value.songId === 'string' &&
  isSignedUpload(value.upload) &&
  (value.status === 'queued' || value.status === 'failed') &&
  (value.stage === 'ready' || value.stage === 'uploading' || value.stage === 'uploaded') &&
  typeof value.createdAt === 'string' &&
  (value.lastError === undefined || typeof value.lastError === 'string');

const readQueue = async (): Promise<SongUploadQueueEntry[]> => {
  const { file } = requireQueueFiles();
  if (!file.exists) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch (error) {
    throw new Error(
      `Could not read the pending upload queue: ${
        error instanceof Error ? error.message : 'invalid queue data'
      }`,
    );
  }

  if (!Array.isArray(parsed) || !parsed.every(isQueueEntry)) {
    throw new Error('The pending upload queue contains invalid data.');
  }
  return parsed;
};

const writeQueue = async (entries: SongUploadQueueEntry[]): Promise<void> => {
  const { directory, file } = requireQueueFiles();
  directory.create({ idempotent: true, intermediates: true });
  const temporaryFile = new File(directory, 'queue.json.tmp');
  temporaryFile.create({ overwrite: true });
  temporaryFile.write(JSON.stringify(entries));
  await temporaryFile.move(file, { overwrite: true });
};

export const getSongUploadQueue = (): Promise<SongUploadQueueEntry[]> =>
  withQueueLock(readQueue);

export const enqueueSongUpload = async (
  entry: NewSongUploadQueueEntry,
): Promise<SongUploadQueueEntry> =>
  withQueueLock(async () => {
    const queue = await readQueue();
    const queuedEntry: SongUploadQueueEntry = {
      ...entry,
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
      status: 'queued',
      stage: 'ready',
      createdAt: new Date().toISOString(),
    };
    await writeQueue([...queue, queuedEntry]);
    return queuedEntry;
  });

export const updateSongUploadQueueEntry = async (
  id: string,
  changes: Partial<Pick<SongUploadQueueEntry, 'songId' | 'upload' | 'status' | 'stage' | 'lastError'>>,
): Promise<SongUploadQueueEntry> =>
  withQueueLock(async () => {
    const queue = await readQueue();
    const entryIndex = queue.findIndex((entry) => entry.id === id);
    if (entryIndex < 0) {
      throw new Error('The pending upload was not found in the queue.');
    }

    const updatedEntry = { ...queue[entryIndex], ...changes };
    const updatedQueue = [...queue];
    updatedQueue[entryIndex] = updatedEntry;
    await writeQueue(updatedQueue);
    return updatedEntry;
  });

export const removeSongUploadQueueEntry = async (id: string): Promise<void> => {
  const removedEntry = await withQueueLock(async () => {
    const queue = await readQueue();
    const updatedQueue = queue.filter((entry) => entry.id !== id);
    const removed = queue.find((entry) => entry.id === id);
    if (updatedQueue.length !== queue.length) {
      await writeQueue(updatedQueue);
    }
    return removed;
  });

  if (removedEntry) {
    try {
      const file = new File(removedEntry.fileUri);
      if (file.exists) {
        file.delete();
      }
    } catch (error) {
      console.warn('[Song upload queue] Could not remove the completed MP3 file.', error);
    }
  }
};
