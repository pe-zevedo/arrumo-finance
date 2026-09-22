import { useCallback, useEffect, useState } from 'react';
import * as ExpoLinking from 'expo-linking';
import { Alert, AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Screen } from '../components/Screen';
import { describeFunctionError } from '../lib/functionErrors';
import { formatDateTime } from '../lib/format';
import { invokeAuthenticatedFunction } from '../lib/invokeFunction';
import { supabase } from '../lib/supabase';
import { colors, radius, spacing } from '../theme';
import type { GmailConnectionStatus } from '../types';

interface EmailScreenProps {
  onDataChanged: () => void;
  onClose?: () => void;
}

const emptyStatus: GmailConnectionStatus = {
  connected: false,
  email_address: null,
  last_sync_at: null,
  last_sync_error: null,
};

const gmailConnectedPath = 'gmail-connected';

function getGmailReturnUrl() {
  return ExpoLinking.createURL(gmailConnectedPath);
}

function isGmailCallback(url: string) {
  try {
    const callbackUrl = new URL(url);
    return callbackUrl.hostname === gmailConnectedPath || callbackUrl.pathname.endsWith(`/${gmailConnectedPath}`);
  } catch {
    return false;
  }
}

export function EmailScreen({ onDataChanged, onClose }: EmailScreenProps) {
  const [status, setStatus] = useState<GmailConnectionStatus>(emptyStatus);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [lastResultIsError, setLastResultIsError] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    const { data, error } = await supabase.rpc('get_gmail_connection_status');
    if (error) {
      setLastResultIsError(true);
      setLastResult(`Connection status error: ${error.message}`);
    } else {
      const row = Array.isArray(data) ? data[0] : data;
      setStatus(row ? (row as GmailConnectionStatus) : emptyStatus);
    }
    setLoadingStatus(false);
  }, []);

  useEffect(() => {
    void loadStatus();

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadStatus();
    });
    const urlSubscription = Linking.addEventListener('url', ({ url }) => {
      if (isGmailCallback(url)) {
        try {
          const callbackUrl = new URL(url);
          const succeeded = callbackUrl.searchParams.get('status') === 'success';
          const callbackMessage = callbackUrl.searchParams.get('message');
          const callbackRequestId = callbackUrl.searchParams.get('requestId');
          setLastResultIsError(!succeeded);
          setLastResult(
            succeeded
              ? 'Gmail connected successfully.'
              : callbackMessage
                ? `Google authorization failed: ${callbackMessage}${callbackRequestId ? `\n\nRequest ID: ${callbackRequestId}` : ''}`
                : `Gmail connection was not completed.${callbackRequestId ? `\n\nRequest ID: ${callbackRequestId}` : ''}`,
          );
        } catch {
          setLastResultIsError(true);
          setLastResult('Gmail returned to the app with an invalid callback URL.');
        }
        void loadStatus();
      }
    });

    return () => {
      appStateSubscription.remove();
      urlSubscription.remove();
    };
  }, [loadStatus]);

  async function connect() {
    setConnecting(true);
    setLastResult(null);
    try {
      const { data, error } = await invokeAuthenticatedFunction<{ authUrl?: unknown }>('gmail-auth-start', {
        returnTo: getGmailReturnUrl(),
      });
      if (error) throw error;

      const authUrl = data?.authUrl;
      if (typeof authUrl !== 'string') throw new Error('The backend did not return a Google authorization URL.');
      setLastResultIsError(false);
      await Linking.openURL(authUrl);
    } catch (error) {
      const details = await describeFunctionError(error, {
        functionName: 'gmail-auth-start',
        actionLabel: 'connect Gmail',
      });
      setLastResultIsError(true);
      setLastResult(details.message);
      Alert.alert(details.title, details.message);
    } finally {
      setConnecting(false);
    }
  }

  async function syncNow() {
    setSyncing(true);
    setLastResult(null);
    try {
      const { data, error } = await invokeAuthenticatedFunction<Record<string, unknown>>('gmail-sync');
      if (error) throw error;

      const summary = data?.summary ?? data;
      const summaryRecord = summary && typeof summary === 'object' ? (summary as Record<string, unknown>) : {};
      const created = Number(summaryRecord.created ?? 0);
      const review = Number(summaryRecord.review ?? 0);
      const ignored = Number(summaryRecord.ignored ?? 0);
      setLastResultIsError(false);
      setLastResult(`Sync complete: ${created} created, ${review} sent to review, ${ignored} ignored.`);
      await loadStatus();
      onDataChanged();
    } catch (error) {
      const details = await describeFunctionError(error, {
        functionName: 'gmail-sync',
        actionLabel: 'scan Gmail',
      });
      setLastResultIsError(true);
      setLastResult(details.message);
      Alert.alert(details.title, details.message);
    } finally {
      setSyncing(false);
    }
  }

  function confirmDisconnect() {
    Alert.alert(
      'Disconnect Gmail?',
      'Automatic email monitoring will stop. Existing bills will remain.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Disconnect', style: 'destructive', onPress: () => void disconnect() },
      ],
    );
  }

  async function disconnect() {
    setDisconnecting(true);
    try {
      const { error } = await invokeAuthenticatedFunction('gmail-disconnect');
      if (error) throw error;

      setStatus(emptyStatus);
      setLastResultIsError(false);
      setLastResult('Gmail disconnected.');
    } catch (error) {
      const details = await describeFunctionError(error, {
        functionName: 'gmail-disconnect',
        actionLabel: 'disconnect Gmail',
      });
      setLastResultIsError(true);
      setLastResult(details.message);
      Alert.alert(details.title, details.message);
    } finally {
      setDisconnecting(false);
    }
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) Alert.alert('Could not sign out', error.message);
  }

  return (
    <Screen
      title="Email monitoring"
      subtitle="Connect a Gmail inbox and turn billing messages into finance lines."
      right={onClose ? <Button label="Close" onPress={onClose} variant="ghost" /> : undefined}
      refreshing={loadingStatus}
      onRefresh={() => void loadStatus()}
    >
      <Card style={styles.connectionCard}>
        <View style={styles.connectionHeader}>
          <View style={[styles.statusDot, status.connected ? styles.statusConnected : styles.statusDisconnected]} />
          <View style={styles.connectionCopy}>
            <Text style={styles.connectionTitle}>{status.connected ? 'Gmail connected' : 'No inbox connected'}</Text>
            <Text style={styles.connectionEmail}>{status.email_address ?? 'Connect the account that receives your bills.'}</Text>
          </View>
        </View>

        {status.connected ? (
          <>
            <View style={styles.syncDetails}>
              <View style={styles.detailLine}>
                <Text style={styles.detailLabel}>Last scan</Text>
                <Text style={styles.detailValue}>{formatDateTime(status.last_sync_at)}</Text>
              </View>
              <View style={styles.detailLine}>
                <Text style={styles.detailLabel}>Access</Text>
                <Text style={styles.detailValue}>Read-only Gmail</Text>
              </View>
            </View>
            {status.last_sync_error ? (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{status.last_sync_error}</Text>
              </View>
            ) : null}
            <Button label="Scan inbox now" onPress={() => void syncNow()} loading={syncing} />
            <Button label="Disconnect Gmail" onPress={confirmDisconnect} loading={disconnecting} variant="secondary" />
          </>
        ) : (
          <Button label="Connect Gmail" onPress={() => void connect()} loading={connecting} />
        )}
      </Card>

      {lastResult ? (
        <Card style={[styles.resultCard, lastResultIsError ? styles.errorResultCard : undefined]}>
          <Text selectable style={[styles.resultText, lastResultIsError ? styles.errorResultText : undefined]}>
            {lastResult}
          </Text>
        </Card>
      ) : null}

      <Card style={styles.howCard}>
        <Text style={styles.sectionTitle}>What the parser checks</Text>
        <View style={styles.step}>
          <Text style={styles.stepNumber}>1</Text>
          <Text style={styles.stepText}>Looks for billing language, a company or sender, a monetary value and a payment date.</Text>
        </View>
        <View style={styles.step}>
          <Text style={styles.stepNumber}>2</Text>
          <Text style={styles.stepText}>Creates a normal line when the fields are clear, or a review line when something is missing.</Text>
        </View>
        <View style={styles.step}>
          <Text style={styles.stepNumber}>3</Text>
          <Text style={styles.stepText}>Stores the Gmail message ID so retries cannot create duplicate bills.</Text>
        </View>
      </Card>

      <Card style={styles.privacyCard}>
        <Text style={styles.sectionTitle}>Privacy</Text>
        <Text style={styles.privacyText}>
          The integration requests Gmail read-only access. OAuth tokens stay on the backend and are encrypted with your deployment secret; they are never stored in the mobile app.
        </Text>
      </Card>

      <Button label="Sign out" onPress={() => void signOut()} variant="ghost" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  connectionCard: {
    gap: spacing.lg,
  },
  connectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  statusDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  statusConnected: {
    backgroundColor: colors.primary,
  },
  statusDisconnected: {
    backgroundColor: colors.textMuted,
  },
  connectionCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  connectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '900',
  },
  connectionEmail: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  syncDetails: {
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  detailLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  detailLabel: {
    color: colors.textMuted,
    fontSize: 13,
  },
  detailValue: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
  errorBox: {
    borderRadius: radius.sm,
    padding: spacing.md,
    backgroundColor: colors.dangerSoft,
  },
  errorText: {
    color: colors.danger,
    fontSize: 12,
    lineHeight: 17,
  },
  resultCard: {
    backgroundColor: colors.primarySoft,
    borderColor: '#A6E2B8',
  },
  resultText: {
    color: colors.primary,
    fontWeight: '700',
    lineHeight: 20,
  },
  errorResultCard: {
    backgroundColor: colors.dangerSoft,
    borderColor: '#F5B7B1',
  },
  errorResultText: {
    color: colors.danger,
  },
  howCard: {
    gap: spacing.lg,
  },
  sectionTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '900',
  },
  step: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
    color: colors.primary,
    textAlign: 'center',
    lineHeight: 28,
    fontWeight: '900',
  },
  stepText: {
    flex: 1,
    color: colors.textMuted,
    lineHeight: 20,
    fontSize: 13,
  },
  privacyCard: {
    gap: spacing.sm,
    backgroundColor: colors.infoSoft,
    borderColor: '#B2CCFF',
  },
  privacyText: {
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
  },
});
