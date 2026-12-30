import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { checkDownloadEngineHealth } from '../services/downloadEngine';

type BackendStatus = 'checking' | 'online' | 'offline' | 'unsupported';

const statusColors: Record<BackendStatus, string> = {
  checking: '#fbbf24',
  online: '#34d399',
  offline: '#fb7185',
  unsupported: '#6b7280',
};

const statusLabels: Record<BackendStatus, string> = {
  checking: 'Checking download backend',
  online: 'Download backend active',
  offline: 'Download backend unavailable',
  unsupported: 'Download backend health check unavailable on web',
};

export function BackendStatusIndicator() {
  const [status, setStatus] = useState<BackendStatus>(
    Platform.OS === 'web' ? 'unsupported' : 'checking',
  );
  const isChecking = useRef(false);

  const checkHealth = useCallback(async () => {
    if (Platform.OS === 'web' || isChecking.current) {
      return;
    }

    isChecking.current = true;
    try {
      setStatus((await checkDownloadEngineHealth()) ? 'online' : 'offline');
    } finally {
      isChecking.current = false;
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }

    void checkHealth();
    const interval = setInterval(() => void checkHealth(), 15000);
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void checkHealth();
      }
    });

    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [checkHealth]);

  const color = statusColors[status];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={statusLabels[status]}
      accessibilityHint="Tap to check the local download service again"
      onPress={() => void checkHealth()}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <View style={styles.serverIcon}>
        <View style={styles.serverRow}>
          <View style={styles.serverLine} />
          <View style={[styles.statusDot, { backgroundColor: color }]} />
        </View>
        <View style={styles.serverRow}>
          <View style={styles.serverLine} />
          <View style={[styles.statusDot, { backgroundColor: color }]} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0, 229, 255, 0.2)',
    borderRadius: 12,
    backgroundColor: '#051120',
  },
  pressed: {
    opacity: 0.7,
  },
  serverIcon: {
    width: 20,
    gap: 3,
  },
  serverRow: {
    height: 7,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    borderRadius: 2,
    borderWidth: 1,
    borderColor: '#7b95b0',
  },
  serverLine: {
    width: 7,
    height: 1,
    backgroundColor: '#7b95b0',
  },
  statusDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
  },
});
