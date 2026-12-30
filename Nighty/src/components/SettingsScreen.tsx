import React, { useEffect, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { BackendStatusIndicator } from './BackendStatusIndicator';
import {
  hasStoredDownloadEngineApiKey,
  removeStoredDownloadEngineApiKey,
  storeDownloadEngineApiKey,
} from '../services/downloadEngine';
import type { SongUploadQueueEntry } from '../services/songUploadQueue';

type SettingsScreenProps = {
  onLogout: () => void;
  pendingUploadCount: number;
  pendingUploads: SongUploadQueueEntry[];
  pendingUploadError: string;
  isProcessingUploads: boolean;
  activeUploadId: string | null;
  activeUploadMessage: string;
  onRetryUploads: () => void;
  onRetryUpload: (jobId: string) => void;
  onDeleteUpload: (jobId: string) => void;
};

const getQueuedSongTitle = (entry: SongUploadQueueEntry): string => {
  if (entry.title?.trim()) {
    return entry.title.trim();
  }

  const videoId = entry.youtubeUrl.match(
    /(?:youtu\.be\/|youtube\.com\/(?:shorts\/|embed\/|live\/)|[?&]v=)([A-Za-z0-9_-]{11})/i,
  )?.[1];
  return videoId ? `YouTube song · ${videoId}` : entry.fileName;
};

export function SettingsScreen({
  onLogout,
  pendingUploadCount,
  pendingUploads,
  pendingUploadError,
  isProcessingUploads,
  activeUploadId,
  activeUploadMessage,
  onRetryUploads,
  onRetryUpload,
  onDeleteUpload,
}: SettingsScreenProps) {
  const [downloadApiKey, setDownloadApiKey] = useState('');
  const [hasStoredDownloadApiKey, setHasStoredDownloadApiKey] = useState(false);
  const [isUpdatingDownloadApiKey, setIsUpdatingDownloadApiKey] = useState(false);
  const [downloadApiKeyMessage, setDownloadApiKeyMessage] = useState('');
  const [downloadApiKeyError, setDownloadApiKeyError] = useState(false);

  useEffect(() => {
    let isMounted = true;
    void hasStoredDownloadEngineApiKey()
      .then((hasKey) => {
        if (isMounted) {
          setHasStoredDownloadApiKey(hasKey);
        }
      })
      .catch((error: unknown) => {
        if (isMounted) {
          setDownloadApiKeyError(true);
          setDownloadApiKeyMessage(
            error instanceof Error ? error.message : 'Could not check the saved API key.',
          );
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const handleSaveDownloadApiKey = async () => {
    try {
      setIsUpdatingDownloadApiKey(true);
      await storeDownloadEngineApiKey(downloadApiKey);
      setHasStoredDownloadApiKey(true);
      setDownloadApiKey('');
      setDownloadApiKeyError(false);
      setDownloadApiKeyMessage('API key saved securely on this device.');
    } catch (error) {
      setDownloadApiKeyError(true);
      setDownloadApiKeyMessage(
        error instanceof Error ? error.message : 'Could not save the download service API key.',
      );
    } finally {
      setIsUpdatingDownloadApiKey(false);
    }
  };

  const handleRemoveDownloadApiKey = async () => {
    try {
      setIsUpdatingDownloadApiKey(true);
      await removeStoredDownloadEngineApiKey();
      setHasStoredDownloadApiKey(false);
      setDownloadApiKeyError(false);
      setDownloadApiKeyMessage('Saved API key removed.');
    } catch (error) {
      setDownloadApiKeyError(true);
      setDownloadApiKeyMessage(
        error instanceof Error ? error.message : 'Could not remove the saved API key.',
      );
    } finally {
      setIsUpdatingDownloadApiKey(false);
    }
  };

  const confirmRemoveQueuedUpload = (entry: SongUploadQueueEntry) => {
    const title = getQueuedSongTitle(entry);
    Alert.alert(
      'Remove queued song?',
      `Remove "${title}" from the upload queue and delete its local audio file?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => onDeleteUpload(entry.id),
        },
      ],
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <StatusBar style="light" />

      {/* ── Top Bar matching LibraryScreen ── */}
      <View style={styles.topBar}>
        <View style={styles.topBarLeft}>
          <View style={styles.topBarIcon}>
            <Text style={styles.topBarIconText}>♫</Text>
          </View>
          <Text style={styles.topBarTitle} numberOfLines={1} ellipsizeMode="tail">
            NightWrapUp
          </Text>
        </View>
        <View style={styles.topBarActions}>
          <BackendStatusIndicator />
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.sectionHeader}>ACCOUNT</Text>
        <View style={styles.card}>
          <Pressable
            style={({ pressed }) => [styles.actionButton, pressed && styles.actionButtonPressed]}
            onPress={() => void Linking.openURL('https://nightwrapup.ziax.online/')}
          >
            <Text style={styles.actionTitle}>Manage mobile key</Text>
            <Text style={styles.actionChevron}>›</Text>
          </Pressable>
        </View>

        {pendingUploadCount > 0 && (
          <>
            <Text style={styles.sectionHeader}>UPLOAD QUEUE</Text>
            <View style={styles.card}>
              <Text style={styles.infoLabel}>
                {pendingUploadCount} pending
              </Text>
              <Text style={styles.infoValue}>
                Songs upload automatically. Use Upload now to prioritize one.
              </Text>
              {pendingUploadError ? (
                <Text style={[styles.infoValue, styles.downloadApiKeyMessageError]}>
                  {pendingUploadError}
                </Text>
              ) : null}
              <View style={styles.queueList}>
                {pendingUploads.map((entry) => {
                  const isActive = activeUploadId === entry.id;
                  const title = getQueuedSongTitle(entry);
                  const status = isActive
                    ? activeUploadMessage || 'Uploading…'
                    : entry.status === 'failed'
                      ? 'Upload failed'
                      : entry.stage === 'uploaded'
                        ? 'Finishing upload'
                        : entry.stage === 'uploading'
                          ? 'Waiting to resume'
                          : 'Waiting to upload';

                  return (
                    <View key={entry.id} style={styles.queueEntry}>
                      <Text style={styles.queueEntryTitle} numberOfLines={1}>
                        {title}
                      </Text>
                      <Text
                        style={[
                          styles.queueEntryStatus,
                          entry.status === 'failed' && styles.downloadApiKeyMessageError,
                        ]}
                        numberOfLines={1}
                      >
                        {status}
                      </Text>
                      {entry.status === 'failed' && entry.lastError ? (
                        <Text style={styles.queueEntryError} numberOfLines={2}>
                          {entry.lastError}
                        </Text>
                      ) : null}
                      <View style={styles.queueEntryActions}>
                        <Pressable
                          style={({ pressed }) => [
                            styles.queueSongButton,
                            isActive && styles.downloadApiKeyButtonDisabled,
                            pressed && !isActive && styles.downloadApiKeyButtonPressed,
                          ]}
                          disabled={isActive}
                          onPress={() => onRetryUpload(entry.id)}
                          accessibilityRole="button"
                          accessibilityLabel={`Upload ${title} now`}
                        >
                          {isActive ? (
                            <ActivityIndicator color="#00e5ff" size="small" />
                          ) : (
                            <Text style={styles.queueRetryText}>
                              {entry.status === 'failed' ? 'Retry' : 'Upload now'}
                            </Text>
                          )}
                        </Pressable>
                        <Pressable
                          style={({ pressed }) => [
                            styles.queueDeleteButton,
                            isActive && styles.downloadApiKeyButtonDisabled,
                            pressed && !isActive && styles.downloadApiKeyButtonPressed,
                          ]}
                          disabled={isActive}
                          onPress={() => confirmRemoveQueuedUpload(entry)}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${title} from the upload queue`}
                        >
                          <Text style={styles.queueDeleteText}>×</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
              <Pressable
                style={({ pressed }) => [
                  styles.queueRetryButton,
                  isProcessingUploads && styles.downloadApiKeyButtonDisabled,
                  pressed && !isProcessingUploads && styles.downloadApiKeyButtonPressed,
                ]}
                disabled={isProcessingUploads}
                onPress={onRetryUploads}
              >
                {isProcessingUploads ? (
                  <ActivityIndicator color="#00e5ff" size="small" />
                ) : (
                  <Text style={styles.queueRetryText}>Retry uploads</Text>
                )}
              </Pressable>
            </View>
          </>
        )}

        <Text style={styles.sectionHeader}>DOWNLOAD ENGINE</Text>
        <View style={styles.card}>
          <Text style={styles.infoValue}>
            {hasStoredDownloadApiKey
              ? 'Key saved securely on this device.'
              : 'Key required for local downloads.'}
          </Text>
          <TextInput
            value={downloadApiKey}
            onChangeText={setDownloadApiKey}
            placeholder="Paste service API key"
            placeholderTextColor="#60758b"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.downloadApiKeyInput}
            editable={!isUpdatingDownloadApiKey}
          />
          <View style={styles.downloadApiKeyActions}>
            <Pressable
              style={({ pressed }) => [
                styles.downloadApiKeySaveButton,
                (!downloadApiKey.trim() || isUpdatingDownloadApiKey) &&
                  styles.downloadApiKeyButtonDisabled,
                pressed && downloadApiKey.trim() && styles.downloadApiKeyButtonPressed,
              ]}
              disabled={!downloadApiKey.trim() || isUpdatingDownloadApiKey}
              onPress={() => void handleSaveDownloadApiKey()}
            >
              {isUpdatingDownloadApiKey ? (
                <ActivityIndicator color="#030914" size="small" />
              ) : (
                <Text style={styles.downloadApiKeySaveText}>Save</Text>
              )}
            </Pressable>
            {hasStoredDownloadApiKey ? (
              <Pressable
                style={({ pressed }) => [
                  styles.downloadApiKeyRemoveButton,
                  isUpdatingDownloadApiKey && styles.downloadApiKeyButtonDisabled,
                  pressed && styles.downloadApiKeyButtonPressed,
                ]}
                disabled={isUpdatingDownloadApiKey}
                onPress={() => void handleRemoveDownloadApiKey()}
              >
                <Text style={styles.downloadApiKeyRemoveText}>Remove</Text>
              </Pressable>
            ) : null}
          </View>
          {downloadApiKeyMessage ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[
                styles.downloadApiKeyMessage,
                downloadApiKeyError && styles.downloadApiKeyMessageError,
              ]}
            >
              {downloadApiKeyMessage}
            </Text>
          ) : null}
        </View>

        <Pressable
          style={({ pressed }) => [styles.logoutButton, pressed && styles.logoutButtonPressed]}
          onPress={onLogout}
        >
          <Text style={styles.logoutText}>Sign out</Text>
        </Pressable>

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: '#030914',
  },
  scrollView: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 229, 255, 0.12)',
  },
  topBarLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topBarActions: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topBarIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: '#00e5ff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#00e5ff',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
    elevation: 5,
  },
  topBarIconText: {
    color: '#030914',
    fontSize: 20,
    fontWeight: '900',
  },
  topBarTitle: {
    flexShrink: 1,
    minWidth: 0,
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 112,
  },
  sectionHeader: {
    color: '#00e5ff',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 8,
    marginTop: 8,
  },
  card: {
    backgroundColor: '#051120',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.15)',
    padding: 16,
    marginBottom: 16,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#07172b',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  actionButtonPressed: {
    backgroundColor: 'rgba(0, 229, 255, 0.12)',
    borderColor: '#00e5ff',
  },
  actionTitle: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  actionChevron: {
    color: '#00e5ff',
    fontSize: 20,
    fontWeight: '600',
  },
  infoLabel: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  infoValue: {
    color: '#7b95b0',
    fontSize: 12,
    marginTop: 2,
  },
  downloadApiKeyInput: {
    color: '#ffffff',
    backgroundColor: '#07172b',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.25)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 12,
  },
  downloadApiKeyActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  downloadApiKeySaveButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
    backgroundColor: '#00e5ff',
    borderRadius: 10,
  },
  downloadApiKeySaveText: {
    color: '#030914',
    fontSize: 13,
    fontWeight: '800',
  },
  downloadApiKeyRemoveButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 16,
    backgroundColor: '#07172b',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.45)',
  },
  downloadApiKeyRemoveText: {
    color: '#fb7185',
    fontSize: 13,
    fontWeight: '700',
  },
  downloadApiKeyButtonDisabled: {
    opacity: 0.55,
  },
  downloadApiKeyButtonPressed: {
    opacity: 0.8,
  },
  queueRetryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    marginTop: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.4)',
    backgroundColor: '#07172b',
  },
  queueRetryText: {
    color: '#00e5ff',
    fontSize: 13,
    fontWeight: '700',
  },
  queueList: {
    gap: 10,
    marginTop: 12,
  },
  queueEntry: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.15)',
    backgroundColor: '#07172b',
  },
  queueEntryTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  queueEntryStatus: {
    color: '#7b95b0',
    fontSize: 12,
    marginTop: 4,
  },
  queueEntryError: {
    color: '#fb7185',
    fontSize: 11,
    marginTop: 4,
  },
  queueEntryActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  queueSongButton: {
    flex: 1,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.4)',
    backgroundColor: '#051120',
  },
  queueDeleteButton: {
    width: 40,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(251, 113, 133, 0.45)',
    backgroundColor: '#16080e',
  },
  queueDeleteText: {
    color: '#fb7185',
    fontSize: 22,
    lineHeight: 24,
    fontWeight: '600',
  },
  downloadApiKeyMessage: {
    color: '#34d399',
    fontSize: 12,
    marginTop: 8,
  },
  downloadApiKeyMessageError: {
    color: '#fb7185',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#16080e',
    borderWidth: 1,
    borderColor: 'rgba(255, 80, 80, 0.35)',
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 8,
  },
  logoutButtonPressed: {
    backgroundColor: 'rgba(255, 80, 80, 0.2)',
  },
  logoutText: {
    color: '#ff6b6b',
    fontSize: 15,
    fontWeight: '700',
  },
  bottomSpacer: {
    height: 8,
  },
});
