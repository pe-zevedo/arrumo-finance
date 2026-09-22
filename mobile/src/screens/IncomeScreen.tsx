import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { CameraView, useCameraPermissions, type CameraView as CameraViewType } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sharing from 'expo-sharing';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Field } from '../components/Field';
import { Screen } from '../components/Screen';
import { SegmentedControl } from '../components/SegmentedControl';
import { ExistingIncomeReports } from '../components/ExistingIncomeReports';
import { incomeRequest, moneyCents, type IncomePreview, type IncomeReportPayload, type SavedIncomeReport } from '../lib/incomeReports';
import { describeFunctionError } from '../lib/functionErrors';
import { parsePtDate } from '../lib/format';
import { invokeAuthenticatedFunction } from '../lib/invokeFunction';
import { supabase } from '../lib/supabase';
import { colors, radius, spacing } from '../theme';

interface IncomeEntry {
  id?: string;
  annualTemplateName?: string;
  name: string;
  titheCents: number;
  faithPromiseCents: number;
  firstfruitsCents: number;
  paymentType: string;
  imageBase64: string;
  imageMimeType: string;
}

interface ParsedIncome {
  name: string | null;
  tithe: number | null;
  faithPromise: number | null;
  firstfruits: number | null;
  paymentType: string;
  confidence: number;
  imageBase64?: string;
  imageMimeType?: string;
}

interface FinancialWorkbookResponse {
  fileName?: string;
  workbookBase64?: string;
  annualTemplateNames?: Record<string, string>;
  needsNameMatch?: boolean;
  missingName?: string;
  missingWeekStart?: string;
  templateNames?: string[];
}

const paymentTypeOptions = [
  { label: 'Espécie', value: 'Espécie' },
  { label: 'Mbway', value: 'Mbway' },
  { label: 'Outro', value: 'Outro' },
] as const;

const scanModeOptions = [
  { label: 'Scan', value: 'scan' },
  { label: 'Re-scan', value: 're-scan' },
] as const;

interface IncomeScreenProps {
  userId: string;
  onDataChanged?: () => void;
}

export function IncomeScreen({ userId, onDataChanged }: IncomeScreenProps) {
  const [mode, setMode] = useState<'scan' | 're-scan' | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      const selected = await AsyncStorage.getItem(`income-capture-mode:${userId}`);
      const legacy = await AsyncStorage.getItem(`arrumo-finance-income-draft:${userId}`);
      let next: 'scan' | 're-scan' = selected === 're-scan' ? 're-scan' : 'scan';
      if (legacy) {
        try {
          const old = JSON.parse(legacy);
          const oldMode = old.reScan ? 're-scan' : 'scan';
          const destination = `arrumo-finance-income-draft:${userId}:${oldMode}`;
          if (!await AsyncStorage.getItem(destination)) await AsyncStorage.setItem(destination, legacy);
          if (old.entries?.length) next = oldMode;
          await AsyncStorage.removeItem(`arrumo-finance-income-draft:${userId}`);
        } catch { /* Keep an unreadable legacy draft for recovery. */ }
      }
      if (active) setMode(next);
    })();
    return () => { active = false; };
  }, [userId]);
  if (!mode) return <Screen title="Income"><Text>Loading draft...</Text></Screen>;
  return <IncomeModeScreen key={`${userId}:${mode}`} userId={userId} scanMode={mode} reScan={mode === 're-scan'} onDataChanged={onDataChanged} onModeChange={(next) => {
    void AsyncStorage.setItem(`income-capture-mode:${userId}`, next);
    setMode(next);
  }} />;
}

function IncomeModeScreen({ userId, reScan, scanMode, onModeChange, onDataChanged }: IncomeScreenProps & {
  reScan: boolean; scanMode: 'scan' | 're-scan'; onModeChange: (mode: 'scan' | 're-scan') => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraViewType | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [parsed, setParsed] = useState<ParsedIncome | null>(null);
  const [draftAmounts, setDraftAmounts] = useState({ tithe: '', faithPromise: '', firstfruits: '' });
  const [entries, setEntries] = useState<IncomeEntry[]>([]);
  const [offering, setOffering] = useState('');
  const [finishing, setFinishing] = useState(false);
  const [responsibleStep, setResponsibleStep] = useState(false);
  const [treasurerName, setTreasurerName] = useState('');
  const [presbyterName, setPresbyterName] = useState('');
  const [reportDate, setReportDate] = useState(previousSundayInput());
  const [editingBusy, setEditingBusy] = useState(false);
  const [reportRefresh, setReportRefresh] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const [oneDriveEmail, setOneDriveEmail] = useState<string | null>(null);
  const [oneDriveFolderName, setOneDriveFolderName] = useState<string | null>(null);
  const [loadingOneDriveStatus, setLoadingOneDriveStatus] = useState(true);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [annualNameMappings, setAnnualNameMappings] = useState<Record<string, string>>({});
  const [missingFinancialName, setMissingFinancialName] = useState<string | null>(null);
  const [missingFinancialWeek, setMissingFinancialWeek] = useState<string | null>(null);
  const [financialNameSearch, setFinancialNameSearch] = useState('');
  const [financialNameOptions, setFinancialNameOptions] = useState<string[]>([]);
  const [financialDropdownOpen, setFinancialDropdownOpen] = useState(false);
  const [pendingCommit, setPendingCommit] = useState<IncomeReportPayload | null>(null);
  const draftKey = `arrumo-finance-income-draft:${userId}:${scanMode}`;

  useEffect(() => {
    void AsyncStorage.getItem(draftKey).then((value) => {
      if (value) {
        try {
          const draft = JSON.parse(value) as { entries?: IncomeEntry[]; offering?: string; finishing?: boolean; treasurerName?: string; presbyterName?: string; reportDate?: string; annualNameMappings?: Record<string, string>; pendingCommit?: IncomeReportPayload; parsed?: ParsedIncome; draftAmounts?: typeof draftAmounts; responsibleStep?: boolean };
          if (Array.isArray(draft.entries)) setEntries(draft.entries);
          if (typeof draft.offering === 'string') setOffering(draft.offering);
          if (typeof draft.finishing === 'boolean') setFinishing(draft.finishing);
          if (typeof draft.treasurerName === 'string') setTreasurerName(draft.treasurerName);
          if (typeof draft.presbyterName === 'string') setPresbyterName(draft.presbyterName);
          if (draft.pendingCommit) setPendingCommit(draft.pendingCommit);
          if (draft.parsed) setParsed(draft.parsed);
          if (draft.draftAmounts) setDraftAmounts(draft.draftAmounts);
          if (typeof draft.responsibleStep === 'boolean') setResponsibleStep(draft.responsibleStep);
          if (typeof draft.reportDate === 'string') setReportDate(draft.reportDate);
          if (draft.annualNameMappings && typeof draft.annualNameMappings === 'object' && !Array.isArray(draft.annualNameMappings)) {
            setAnnualNameMappings(Object.fromEntries(Object.entries(draft.annualNameMappings).filter(([, name]) => typeof name === 'string')));
          }
        } catch {
          void AsyncStorage.removeItem(draftKey);
        }
      }
      setDraftLoaded(true);
    });
  }, [draftKey]);

  useEffect(() => {
    if (!draftLoaded) return;
    void AsyncStorage.setItem(draftKey, JSON.stringify({ entries, offering, finishing, treasurerName, presbyterName, reScan, reportDate, annualNameMappings, pendingCommit, parsed, draftAmounts, responsibleStep }));
  }, [draftKey, draftLoaded, entries, offering, finishing, treasurerName, presbyterName, reScan, reportDate, annualNameMappings, pendingCommit, parsed, draftAmounts, responsibleStep]);

  const loadOneDriveStatus = useCallback(async () => {
    setLoadingOneDriveStatus(true);
    const { data, error } = await supabase.from('onedrive_connections').select('email_address, shared_folder_name').maybeSingle();
    if (!error) {
      setOneDriveEmail(data?.email_address ?? null);
      setOneDriveFolderName(data?.shared_folder_name ?? null);
    }
    setLoadingOneDriveStatus(false);
  }, []);

  useEffect(() => {
    void loadOneDriveStatus();
    const handleUrl = (url: string) => {
      if (!url.includes('onedrive-connected')) return;
      const status = new URL(url.replace('arrumo://', 'https://arrumo.invalid/')).searchParams.get('status');
      const message = new URL(url.replace('arrumo://', 'https://arrumo.invalid/')).searchParams.get('message');
      setResult(status === 'success' ? 'OneDrive connected. Finish entries will now archive the original photos.' : `OneDrive connection failed: ${message ?? 'unknown error'}`);
      if (status === 'success') void loadOneDriveStatus();
    };
    const subscription = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    void Linking.getInitialURL().then((url) => { if (url) handleUrl(url); });
    return () => subscription.remove();
  }, [loadOneDriveStatus]);

  function resetDraft() {
    setParsed(null);
    setDraftAmounts({ tithe: '', faithPromise: '', firstfruits: '' });
    setCameraOpen(false);
    setScanning(false);
  }

  async function openCamera() {
    setResult(null);
    if (!permission?.granted) {
      const next = await requestPermission();
      if (!next.granted) {
        Alert.alert('Camera permission required', 'Allow camera access in iPhone Settings to scan a handwritten entry.');
        return;
      }
    }
    setCameraOpen(true);
  }

  async function capture() {
    if (!cameraRef.current || scanning) return;
    try {
      const picture = await cameraRef.current.takePictureAsync({ base64: true, quality: 0.82 });
      if (!picture?.base64) throw new Error('The camera did not return an image.');
      await parseImage(picture.base64, 'image/jpeg');
    } catch (error) {
      if (error instanceof Error && error.message === 'The camera did not return an image.') {
        setResult(error.message);
        Alert.alert('Could not read photo', `${error.message}\n\nYou can try the photo again.`);
      }
    }
  }

  async function uploadPicture() {
    if (scanning) return;
    setResult(null);
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 0.82,
      base64: true,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset?.base64) {
      Alert.alert('Could not load picture', 'The selected picture did not include image data. Please try another picture.');
      return;
    }
    await parseImage(asset.base64, asset.mimeType ?? 'image/jpeg');
  }

  async function parseImage(imageBase64: string, mimeType: string) {
    setScanning(true);
    setResult(null);
    try {
      const { data, error } = await invokeAuthenticatedFunction<ParsedIncome>('income-parse', { imageBase64, mimeType });
      if (error) throw error;
      if (!data) throw new Error('The handwriting could not be read.');
      setParsed({ ...data, imageBase64, imageMimeType: mimeType });
      setDraftAmounts({
        tithe: formatDraftAmount(data.tithe),
        faithPromise: formatDraftAmount(data.faithPromise),
        firstfruits: formatDraftAmount(data.firstfruits),
      });
      setCameraOpen(false);
    } catch (error) {
      const details = await describeFunctionError(error, { functionName: 'income-parse', actionLabel: 'read this handwritten entry' });
      const message = details.message || 'The handwriting could not be read.';
      setResult(message);
      Alert.alert(details.title || 'Could not read handwriting', `${message}\n\nYou can try the photo again.`);
    } finally {
      setScanning(false);
    }
  }

  function addEntry() {
    if (!parsed) return;
    const name = parsed.name?.trim() ?? '';
    if (!name) {
      Alert.alert('Missing name', 'Check the contributor name before adding this entry.');
      return;
    }
    const values = {
      titheCents: toCents(parseOptionalDecimal(draftAmounts.tithe)),
      faithPromiseCents: toCents(parseOptionalDecimal(draftAmounts.faithPromise)),
      firstfruitsCents: toCents(parseOptionalDecimal(draftAmounts.firstfruits)),
    };
    if (values.titheCents + values.faithPromiseCents + values.firstfruitsCents <= 0) {
      Alert.alert('Missing values', 'Enter at least one amount before adding this entry.');
      return;
    }
    setEntries((current) => [...current, {
      name,
      ...values,
      paymentType: parsed.paymentType,
      imageBase64: parsed.imageBase64 ?? '',
      imageMimeType: parsed.imageMimeType ?? 'image/jpeg',
    }]);
    resetDraft();
  }

  function startFinishing() {
    if (!validateReportDetails()) return;
    setResponsibleStep(false);
    setFinishing(true);
  }

  function validateReportDetails() {
    if (!treasurerName.trim() || !presbyterName.trim()) {
      Alert.alert('Missing responsible names', 'Enter both the Tesoureiro and Presbítero for this Sunday.');
      return false;
    }
    const weekStart = parsePtDate(reportDate);
    if (!weekStart || new Date(`${weekStart}T12:00:00Z`).getUTCDay() !== 0) {
      Alert.alert('Invalid report date', 'Enter the Sunday date as DD/MM/YYYY.');
      return false;
    }
    return true;
  }

  async function startWeeklyReport() {
    if (!validateReportDetails()) return;
    setResponsibleStep(false);
    await openCamera();
  }

  async function startPictureUpload() {
    if (!validateReportDetails()) return;
    setResponsibleStep(false);
    await uploadPicture();
  }

  function reportEntries() {
    return entries.map(({ imageBase64: _imageBase64, imageMimeType: _imageMimeType, ...entry }) => entry);
  }

  function clearPendingReport() {
    setPendingCommit(null);
    setMissingFinancialName(null);
    setMissingFinancialWeek(null);
    setFinancialNameOptions([]);
    setFinancialNameSearch('');
    setFinancialDropdownOpen(false);
  }

  async function previewReport() {
    if (!validateReportDetails()) return;
    const offeringCents = moneyCents(offering, true);
    if (offeringCents === null) {
      Alert.alert('Invalid Alçadas value', 'Enter an amount of 0 or more, with up to two decimal places. Use 0 if there were no Alçadas.');
      return;
    }
    clearPendingReport();
    setResult(null);
    setScanning(true);
    try {
      const weekStart = parsePtDate(reportDate)!;
      const { data, error } = await invokeAuthenticatedFunction<IncomePreview>('income-report', {
        reScan,
        weekStart,
        offeringCents,
        entries: reportEntries(),
        treasurerName: treasurerName.trim(),
        presbyterName: presbyterName.trim(),
        previewOnly: true,
      });
      if (error) throw error;
      if (!data?.fileName || !data.workbookBase64) throw new Error('The weekly report was not returned.');
      const payload: IncomeReportPayload = { reScan, weekStart, offeringCents, entries: data.entries, commitId: data.commitId, treasurerName: treasurerName.trim(), presbyterName: presbyterName.trim() };
      setEntries((current) => current.map((entry, index) => ({ ...entry, ...data.entries[index] })));
      const target = `${FileSystem.documentDirectory}${data.fileName}`;
      await FileSystem.writeAsStringAsync(target, data.workbookBase64, { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(target, { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      Alert.alert(
        'Weekly report ready',
        `${data.fileName}\n\nDo you want to save it and add it to the weekly reports folder?`,
        [
          { text: 'Keep draft', style: 'cancel' },
          { text: 'Accept and save', onPress: () => void commitReport(payload) },
        ],
      );
    } catch (error) {
      const details = await describeFunctionError(error, { functionName: 'income-report', actionLabel: 'generate the weekly report' });
      setResult(details.message);
      Alert.alert(details.title, details.message);
    } finally {
      setScanning(false);
    }
  }

  async function commitReport(payload: IncomeReportPayload) {
    setScanning(true);
    setPendingCommit(payload);
    const { weekStart, offeringCents } = payload;
    let failedFunction = 'onedrive-upload-income-evidence';
    try {
      failedFunction = 'income-financials';
      const financials = await invokeAuthenticatedFunction<FinancialWorkbookResponse>('income-financials', { reScan, weekStart, offeringCents, entries: payload.entries, nameMappings: annualNameMappings });
      if (financials.error) throw financials.error;
      if (financials.data?.needsNameMatch && financials.data.missingName) {
        setMissingFinancialName(financials.data.missingName);
        setMissingFinancialWeek(financials.data.missingWeekStart ?? null);
        setFinancialNameOptions(financials.data.templateNames ?? []);
        setFinancialNameSearch('');
        setFinancialDropdownOpen(false);
        setResult(`Choose the matching name for “${financials.data.missingName}” from the annual template.`);
        return;
      }
      if (!financials.data?.fileName || !financials.data.workbookBase64) throw new Error('The Almada 2026 financial workbook was not returned.');
      failedFunction = 'income-report';
      const approvedEntries = payload.entries.map((entry) => ({
        ...entry, annualTemplateName: financials.data?.annualTemplateNames?.[entry.name],
      }));
      const committed = await incomeRequest<{ fileName: string; report: SavedIncomeReport }>('income-report', { ...payload, entries: approvedEntries });
      failedFunction = 'onedrive-upload-income-evidence';
      for (const [index, entry] of entries.entries()) {
        if (!entry.imageBase64) throw new Error(`The original photo for ${entry.name} is missing. Scan this entry again before finishing.`);
        const entryId = payload.entries[index]?.id;
        if (!entryId) throw new Error('The saved entry ID is missing. Preview the report again.');
        const upload = await invokeAuthenticatedFunction<{ itemId?: string }>('onedrive-upload-income-evidence', {
          weekStart,
          entryId,
          contributorName: entry.name,
          fileName: `${weekStart}-${String(index + 1).padStart(2, '0')}-${entry.name}.jpg`,
          mimeType: entry.imageMimeType,
          imageBase64: entry.imageBase64,
          reScan,
        });
        if (upload.error) throw upload.error;
      }
      failedFunction = 'onedrive-upload-weekly-report';
      await incomeRequest('onedrive-upload-weekly-report', { weekStart, revision: committed.report.revision, reScan });
      const localWorkbook = `${FileSystem.documentDirectory}${financials.data.fileName}`;
      await FileSystem.writeAsStringAsync(localWorkbook, financials.data.workbookBase64, { encoding: FileSystem.EncodingType.Base64 });
      setResult(`Saved ${committed.fileName} and updated ${financials.data.fileName}.`);
      setEntries([]);
      setOffering('');
      setFinishing(false);
      setResponsibleStep(false);
      setTreasurerName('');
      setPresbyterName('');
      setReportDate(previousSundayInput());
      setAnnualNameMappings({});
      clearPendingReport();
      await AsyncStorage.removeItem(draftKey);
      setReportRefresh((value) => value + 1);
      onDataChanged?.();
    } catch (error) {
      const details = await describeFunctionError(error, { functionName: failedFunction, actionLabel: 'save the weekly report' });
      setResult(details.message);
      Alert.alert(details.title, details.message);
    } finally {
      setScanning(false);
    }
  }

  async function connectOneDrive() {
    try {
      const { data, error } = await invokeAuthenticatedFunction<{ authUrl?: string }>('onedrive-auth-start', { returnTo: Linking.createURL('onedrive-connected') });
      if (error) throw error;
      if (!data?.authUrl) throw new Error('Microsoft authorization link was not returned.');
      const returnUrl = Linking.createURL('onedrive-connected');
      const browserResult = await WebBrowser.openAuthSessionAsync(data.authUrl, returnUrl);
      if (browserResult.type === 'success') {
        const callbackUrl = new URL(browserResult.url.replace('arrumo://', 'https://arrumo.invalid/'));
        const status = callbackUrl.searchParams.get('status');
        const message = callbackUrl.searchParams.get('message');
        setResult(status === 'success' ? 'OneDrive connected. Finish entries will now archive the original photos.' : `OneDrive connection failed: ${message ?? 'unknown error'}`);
        if (status === 'success') void loadOneDriveStatus();
      }
    } catch (error) {
      const details = await describeFunctionError(error, { functionName: 'onedrive-auth-start', actionLabel: 'connect OneDrive' });
      setResult(details.message);
      Alert.alert(details.title || 'Could not connect OneDrive', details.message);
    }
  }

  async function createMonthlyPdf() {
    setScanning(true);
    try {
      const { data, error } = await invokeAuthenticatedFunction<{ fileName?: string }>('onedrive-create-monthly-pdf', { monthKey: currentMonthKey(), reScan });
      if (error) throw error;
      if (!data?.fileName) throw new Error('The monthly PDF was not returned.');
      setResult(`Saved ${data.fileName} to OneDrive.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create the monthly PDF.';
      setResult(message);
      Alert.alert('Could not create monthly PDF', message);
    } finally {
      setScanning(false);
    }
  }

  function confirmCreateMonthlyPdf() {
    const monthKey = currentMonthKey();
    Alert.alert(
      'Create monthly PDF?',
      `This will create “${monthKey} Comprovativos financeiros.pdf” and save it in the OneDrive folder “${oneDriveFolderName ?? 'your connected folder'}${reScan ? '/re-scan' : `/${monthKey}`}”.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Create and save', onPress: () => void createMonthlyPdf() },
      ],
    );
  }

  const scanModeLocked = !draftLoaded || scanning || cameraOpen || editingBusy;

  return (
    <Screen title="Income" subtitle="Scan handwritten entries and prepare this week's financial report.">
      <SegmentedControl value={scanMode} options={scanModeOptions} onChange={onModeChange} disabled={scanModeLocked} />

      {cameraOpen ? (
        <Card style={styles.cameraCard}>
          <CameraView ref={cameraRef} style={styles.camera} facing="back" />
          <View style={styles.cameraActions}>
            <Button label="Cancel" variant="secondary" onPress={() => setCameraOpen(false)} />
            <Button label={scanning ? 'Reading…' : 'Take photo'} onPress={() => void capture()} loading={scanning} />
          </View>
        </Card>
      ) : null}

      {!cameraOpen && !parsed && !finishing && !responsibleStep ? (
        <Card style={styles.startCard}>
          <Text style={styles.cardTitle}>{scanMode === 're-scan' ? 'Re-scan report' : 'Weekly report'}</Text>
          <Text style={styles.helperText}>{scanMode === 're-scan' ? 'Destination: Re-Scan folders' : 'Destination: Main folders'}</Text>
          <Button
            label={scanMode === 're-scan' ? 'Start re-scan' : 'Start weekly report'}
            onPress={() => setResponsibleStep(true)}
            disabled={!draftLoaded || scanning || editingBusy}
          />
          <View style={styles.connectionRow}>
            <View style={[styles.statusDot, oneDriveEmail ? styles.statusConnected : styles.statusDisconnected]} />
            <View style={styles.connectionCopy}>
              <Text style={styles.connectionTitle}>{loadingOneDriveStatus ? 'Checking OneDrive…' : oneDriveEmail ? 'OneDrive connected' : 'OneDrive not connected'}</Text>
              <Text style={styles.connectionEmail}>{oneDriveEmail ?? 'Connect the account that stores your financial evidence.'}</Text>
              {oneDriveFolderName ? <Text style={styles.connectionEmail}>Folder: {oneDriveFolderName}{reScan ? ' / re-scan' : ''}</Text> : null}
            </View>
          </View>
          {!oneDriveEmail ? <Button label="Connect OneDrive" variant="secondary" onPress={() => void connectOneDrive()} /> : null}
          <Button label="Create this month's PDF" variant="secondary" onPress={confirmCreateMonthlyPdf} loading={scanning} />
        </Card>
      ) : null}

      {responsibleStep && !cameraOpen && !parsed ? (
        <Card style={styles.formCard}>
          <Text style={styles.cardTitle}>Who was responsible this Sunday?</Text>
          <Field label="Report Sunday" value={reportDate} onChangeText={setReportDate} placeholder="DD/MM/YYYY" keyboardType="numbers-and-punctuation" />
          <Field label="Tesoureiro" value={treasurerName} onChangeText={setTreasurerName} autoCapitalize="words" placeholder="Full name" />
          <Field label="Presbítero" value={presbyterName} onChangeText={setPresbyterName} autoCapitalize="words" placeholder="Full name" />
          <Text style={styles.fieldLabel}>Destination</Text>
          <View style={styles.destinationBanner}>
            <Text style={styles.destinationTitle}>{reScan ? 'Re-scan folders' : 'Main folders'}</Text>
            <Text style={styles.helperText}>{reScan ? 'Files will be saved with a new name in the Re-Scan folders.' : 'Files will be saved in the regular report and evidence folders.'}</Text>
          </View>
          <View style={styles.photoActions}>
            <Button label="Take photo" onPress={() => void startWeeklyReport()} style={styles.actionButton} />
            <Button label="Upload picture" variant="secondary" onPress={() => void startPictureUpload()} style={styles.actionButton} />
          </View>
          {!entries.length ? <Button label="Continue without entries" variant="secondary" onPress={startFinishing} disabled={scanning} /> : null}
          <Button label="Cancel" variant="secondary" onPress={() => setResponsibleStep(false)} />
        </Card>
      ) : null}

      {parsed ? (
        <Card style={styles.formCard}>
          <Text style={styles.cardTitle}>Review this entry</Text>
          <Text style={styles.confidence}>OCR confidence: {Math.round(parsed.confidence * 100)}%</Text>
          <Field label="Name" value={parsed.name ?? ''} onChangeText={(name) => setParsed({ ...parsed, name })} autoCapitalize="words" />
          <Text style={styles.fieldLabel}>Values from this form</Text>
          <Field label="Dízimo" value={draftAmounts.tithe} onChangeText={(value) => { setDraftAmounts((current) => ({ ...current, tithe: value })); setParsed({ ...parsed, tithe: parseOptionalDecimal(value) }); }} keyboardType="decimal-pad" />
          <Field label="Promessa de fé" value={draftAmounts.faithPromise} onChangeText={(value) => { setDraftAmounts((current) => ({ ...current, faithPromise: value })); setParsed({ ...parsed, faithPromise: parseOptionalDecimal(value) }); }} keyboardType="decimal-pad" />
          <Field label="Primícias" value={draftAmounts.firstfruits} onChangeText={(value) => { setDraftAmounts((current) => ({ ...current, firstfruits: value })); setParsed({ ...parsed, firstfruits: parseOptionalDecimal(value) }); }} keyboardType="decimal-pad" />
          <Text style={styles.fieldLabel}>Payment type</Text>
          <SegmentedControl value={paymentTypeOptions.some((option) => option.value === parsed.paymentType) ? parsed.paymentType : 'Outro'} onChange={(paymentType) => setParsed({ ...parsed, paymentType })} options={paymentTypeOptions} />
          <Button label="Add entry" onPress={addEntry} />
          <View style={styles.photoActions}>
            <Button label="Try camera" variant="secondary" onPress={() => void openCamera()} />
            <Button label="Upload picture" variant="secondary" onPress={() => void uploadPicture()} />
          </View>
        </Card>
      ) : null}

      {entries.length || finishing ? (
        <Card style={styles.listCard}>
          <Text style={styles.cardTitle}>Totals this week</Text>
          <View style={styles.summaryGrid}>
            <SummaryLine label="Dízimos" cents={incomeTotals(entries).titheCents} />
            <SummaryLine label="Promessas de fé" cents={incomeTotals(entries).faithPromiseCents} />
            <SummaryLine label="Primícias" cents={incomeTotals(entries).firstfruitsCents} />
            <SummaryLine label="Expected deposit" cents={cashTotalCents(entries)} />
          </View>
          <View style={styles.listHeader}>
            <Text style={styles.cardTitle}>Entries this week</Text>
            <Text style={styles.count}>{entries.length}</Text>
          </View>
          {entries.map((entry, index) => (
            <View key={`${entry.name}-${index}`} style={styles.entryRow}>
              <View style={styles.entryCopy}>
                <Text style={styles.entryName}>{entry.name}</Text>
                <Text style={styles.entryMeta}>{entryBreakdown(entry)} · {entry.paymentType}</Text>
              </View>
              <Text style={styles.entryAmount}>{formatAmount(entryTotalCents(entry))}</Text>
            </View>
          ))}
          {!finishing ? <Button label="Finish entries" onPress={startFinishing} /> : null}
        </Card>
      ) : null}

      {finishing ? (
        <Card style={styles.formCard}>
          <Text style={styles.cardTitle}>Final step</Text>
          <Field label="Alçadas (Entradas de oferta)" value={offering} onChangeText={(value) => { setOffering(value); clearPendingReport(); }} placeholder="0,00" keyboardType="decimal-pad" editable={!scanning && !pendingCommit} />
          {missingFinancialName ? (
            <View style={styles.matchBox}>
              <Text style={styles.fieldLabel}>Match annual template name</Text>
              <Text style={styles.helperText}>“{missingFinancialName}”</Text>
              {missingFinancialWeek ? <Text style={styles.helperText}>Report: {missingFinancialWeek.split('-').reverse().join('/')}{missingFinancialWeek !== parsePtDate(reportDate) ? ' (previously saved week)' : ''}</Text> : null}
              <Pressable accessibilityRole="combobox" accessibilityLabel="Annual template name" accessibilityState={{ expanded: financialDropdownOpen }} onPress={() => setFinancialDropdownOpen((open) => !open)} style={styles.dropdownTrigger}>
                <Text style={styles.dropdownLabel}>Select template name</Text>
                <Text accessibilityElementsHidden>{financialDropdownOpen ? '\u25b4' : '\u25be'}</Text>
              </Pressable>
              {financialDropdownOpen ? (
                <View style={styles.dropdown}>
                  <Field label="Search names" value={financialNameSearch} onChangeText={setFinancialNameSearch} autoCapitalize="words" placeholder="Search annual names" />
                  <ScrollView style={styles.dropdownList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
                    {financialNameOptions.filter((name) => normalizeSearchName(name).includes(normalizeSearchName(financialNameSearch))).map((name) => (
                      <Pressable key={name} accessibilityRole="button" style={styles.dropdownOption} onPress={() => {
                        setAnnualNameMappings((current) => ({ ...current, [missingFinancialName]: name }));
                        setMissingFinancialName(null);
                        setFinancialDropdownOpen(false);
                        setResult(`Matched “${missingFinancialName}” to “${name}”.`);
                      }}><Text style={styles.dropdownLabel}>{name}</Text></Pressable>
                    ))}
                    {!financialNameOptions.some((name) => normalizeSearchName(name).includes(normalizeSearchName(financialNameSearch))) ? <Text style={styles.helperText}>No matching names.</Text> : null}
                  </ScrollView>
                </View>
              ) : null}
            </View>
          ) : null}
          {pendingCommit && !missingFinancialName ? <Button label="Continue save" onPress={() => void commitReport(pendingCommit)} loading={scanning} /> : null}
          {!pendingCommit ? <Button label="Preview weekly report" onPress={() => void previewReport()} loading={scanning} /> : null}
          <Button label={entries.length ? 'Add another handwriting' : 'Add handwriting'} variant="secondary" onPress={() => { clearPendingReport(); setFinishing(false); }} disabled={scanning || pendingCommit !== null} />
        </Card>
      ) : null}

      {result ? <Card style={styles.resultCard}><Text style={styles.resultText}>{result}</Text></Card> : null}
      {draftLoaded && !cameraOpen && !parsed && !finishing && !responsibleStep && !entries.length ? (
        <ExistingIncomeReports userId={userId} reScan={reScan} refreshSignal={reportRefresh} onBusyChange={setEditingBusy} onSaved={() => { onDataChanged?.(); setReportRefresh((value) => value + 1); }} />
      ) : null}
    </Screen>
  );
}

function parseDecimal(value: string): number | null {
  const normalized = value.replace(/\s/g, '').replace(',', '.');
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeSearchName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function parseOptionalDecimal(value: string): number | null {
  return parseDecimal(value);
}

function formatDraftAmount(value: number | null): string {
  return value === null ? '' : String(value).replace('.', ',');
}

function toCents(value: number | null): number {
  return value !== null && Number.isFinite(value) && value > 0 ? Math.round(value * 100) : 0;
}

function entryTotalCents(entry: IncomeEntry): number {
  return entry.titheCents + entry.faithPromiseCents + entry.firstfruitsCents;
}

function entryBreakdown(entry: IncomeEntry): string {
  const parts: string[] = [];
  if (entry.titheCents) parts.push(`Dízimo ${formatAmount(entry.titheCents)}`);
  if (entry.faithPromiseCents) parts.push(`Promessa de fé ${formatAmount(entry.faithPromiseCents)}`);
  if (entry.firstfruitsCents) parts.push(`Primícias ${formatAmount(entry.firstfruitsCents)}`);
  return parts.join(' · ');
}

function incomeTotals(entries: IncomeEntry[]) {
  return entries.reduce((totals, entry) => ({
    titheCents: totals.titheCents + entry.titheCents,
    faithPromiseCents: totals.faithPromiseCents + entry.faithPromiseCents,
    firstfruitsCents: totals.firstfruitsCents + entry.firstfruitsCents,
  }), { titheCents: 0, faithPromiseCents: 0, firstfruitsCents: 0 });
}

function cashTotalCents(entries: IncomeEntry[]): number {
  return entries.filter((entry) => entry.paymentType === 'Espécie').reduce((total, entry) => total + entryTotalCents(entry), 0);
}

function SummaryLine({ label, cents }: { label: string; cents: number }) {
  return (
    <View style={styles.summaryLine}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{formatAmount(cents)}</Text>
    </View>
  );
}

function formatAmount(cents: number): string {
  return `${(cents / 100).toFixed(2).replace('.', ',')} €`;
}

function previousSundayIso(): string {
  const date = new Date();
  const day = date.getDay();
  date.setDate(date.getDate() - day);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function previousSundayInput(): string {
  const value = previousSundayIso();
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}

function currentMonthKey(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  startCard: { gap: spacing.md },
  cameraCard: { gap: spacing.md, padding: spacing.sm },
  camera: { height: 420, borderRadius: radius.sm, overflow: 'hidden' },
  cameraActions: { flexDirection: 'row', gap: spacing.sm },
  photoActions: { flexDirection: 'row', gap: spacing.sm },
  actionButton: { flex: 1 },
  destinationBanner: { backgroundColor: colors.surfaceMuted, borderRadius: radius.sm, padding: spacing.md, gap: spacing.xs },
  destinationTitle: { color: colors.text, fontWeight: '800' },
  formCard: { gap: spacing.md },
  matchBox: { gap: spacing.sm, padding: spacing.md, backgroundColor: colors.surfaceMuted, borderRadius: radius.sm },
  dropdown: { gap: spacing.xs },
  dropdownTrigger: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.surface },
  dropdownLabel: { color: colors.text, fontSize: 14, flex: 1, flexShrink: 1 },
  dropdownList: { maxHeight: 240, backgroundColor: colors.surface },
  dropdownOption: { minHeight: 48, justifyContent: 'center', padding: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  listCard: { gap: spacing.md },
  summaryGrid: { gap: spacing.xs, paddingVertical: spacing.xs },
  summaryLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryLabel: { color: colors.textMuted, fontSize: 13 },
  summaryValue: { color: colors.text, fontWeight: '800' },
  resultCard: { backgroundColor: colors.primarySoft, borderColor: '#A6E2B8' },
  resultText: { color: colors.primary, fontWeight: '700', lineHeight: 20 },
  cardTitle: { color: colors.text, fontSize: 18, fontWeight: '900' },
  cardText: { color: colors.textMuted, lineHeight: 20 },
  confidence: { color: colors.textMuted, fontSize: 12 },
  fieldLabel: { color: colors.text, fontSize: 14, fontWeight: '700' },
  helperText: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { color: colors.primary, fontWeight: '900' },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  entryCopy: { flex: 1, gap: 2 },
  entryName: { color: colors.text, fontWeight: '800' },
  entryMeta: { color: colors.textMuted, fontSize: 12 },
  entryAmount: { color: colors.text, fontWeight: '900' },
  connectionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  connectionCopy: { flex: 1, gap: 2 },
  connectionTitle: { color: colors.text, fontWeight: '800' },
  connectionEmail: { color: colors.textMuted, fontSize: 12 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusConnected: { backgroundColor: colors.primary },
  statusDisconnected: { backgroundColor: colors.textMuted },
});
