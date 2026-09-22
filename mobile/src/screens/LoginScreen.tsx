import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { describeAuthError } from '../lib/authErrors';
import { supabase } from '../lib/supabase';
import { colors, radius, spacing } from '../theme';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginScreen() {
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function changeMode(nextMode: 'signIn' | 'signUp') {
    setMode(nextMode);
    setEmailError(null);
    setPasswordError(null);
    setFormError(null);
  }

  async function submit() {
    if (loading) return;

    const normalizedEmail = email.trim().toLowerCase();
    setEmailError(null);
    setPasswordError(null);
    setFormError(null);

    let hasValidationError = false;
    if (!normalizedEmail) {
      setEmailError('Enter your email address.');
      hasValidationError = true;
    } else if (!emailPattern.test(normalizedEmail)) {
      setEmailError('Enter a valid email address.');
      hasValidationError = true;
    }

    if (!password) {
      setPasswordError('Enter your Arrumo password.');
      hasValidationError = true;
    } else if (mode === 'signUp' && password.length < 6) {
      setPasswordError('Use at least 6 characters. Your Supabase project may require a stronger password.');
      hasValidationError = true;
    }

    if (hasValidationError) return;

    setLoading(true);
    try {
      if (mode === 'signIn') {
        const { error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email: normalizedEmail, password });
        if (error) throw error;

        if (!data.session) {
          Alert.alert(
            'Check your inbox',
            'Supabase requires email confirmation for this project. Confirm the signup email, then return here and sign in.',
          );
          changeMode('signIn');
        }
      }
    } catch (error) {
      const details = describeAuthError(error, mode);
      const messageWithCode = details.code ? `${details.message}\n\nSupabase error code: ${details.code}` : details.message;
      setFormError(messageWithCode);
      Alert.alert(details.title, messageWithCode);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView style={styles.keyboard} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.container}>
          <View style={styles.brandBlock}>
            <View style={styles.logo}>
              <Text style={styles.logoText}>€</Text>
            </View>
            <Text style={styles.title}>Arrumo</Text>
            <Text style={styles.subtitle}>Turn bills from email into a clear monthly plan.</Text>
          </View>

          <Card style={styles.card}>
            <Text style={styles.cardTitle}>{mode === 'signIn' ? 'Welcome back' : 'Create your account'}</Text>
            <Field
              label="Email"
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                if (emailError) setEmailError(null);
                if (formError) setFormError(null);
              }}
              error={emailError}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              placeholder="you@example.com"
            />
            <Field
              label="Password"
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                if (passwordError) setPasswordError(null);
                if (formError) setFormError(null);
              }}
              error={passwordError}
              hint={
                mode === 'signUp'
                  ? 'Create a new password for Arrumo. Do not enter your Gmail or Hotmail password.'
                  : 'Use the password you created for Arrumo.'
              }
              secureTextEntry
              textContentType={mode === 'signIn' ? 'password' : 'newPassword'}
              placeholder={mode === 'signIn' ? 'Arrumo password' : 'At least 6 characters'}
              autoCapitalize="none"
              autoCorrect={false}
            />

            {formError ? (
              <View accessibilityRole="alert" style={styles.errorBox}>
                <Text style={styles.errorTitle}>Account request failed</Text>
                <Text selectable style={styles.errorText}>
                  {formError}
                </Text>
              </View>
            ) : null}

            <Button label={mode === 'signIn' ? 'Sign in' : 'Create account'} onPress={() => void submit()} loading={loading} />
            <Button
              label={mode === 'signIn' ? 'New here? Create an account' : 'Already registered? Sign in'}
              onPress={() => changeMode(mode === 'signIn' ? 'signUp' : 'signIn')}
              variant="ghost"
            />
          </Card>

          <Text style={styles.privacy}>
            This first account is your Arrumo login. It does not connect your mailbox. After signing in, Gmail access is granted separately through Google OAuth; the current MVP does not yet monitor Hotmail/Outlook inboxes.
          </Text>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboard: {
    flex: 1,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.xl,
  },
  brandBlock: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  logo: {
    width: 64,
    height: 64,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  logoText: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '800',
  },
  title: {
    color: colors.text,
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: -0.8,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 21,
  },
  card: {
    gap: spacing.lg,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
  },
  errorBox: {
    gap: spacing.sm,
    borderRadius: radius.sm,
    padding: spacing.md,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: '#F5B7B1',
  },
  errorTitle: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '800',
  },
  errorText: {
    color: colors.danger,
    fontSize: 12,
    lineHeight: 18,
  },
  privacy: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
});
