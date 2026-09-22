import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Button } from './Button';
import { Field } from './Field';
import { SegmentedControl } from './SegmentedControl';
import { IncomeNameMatch } from './IncomeNameMatch';
import { incomeRequest, moneyCents, moneyInput, shareIncomePreview, type EditableIncomeEntry, type IncomePreview, type IncomeReportPayload, type SavedIncomeReport } from '../lib/incomeReports';
import { colors, radius, spacing } from '../theme';

interface ReportOption { id: string; week_start: string; revision: number; sync_pending: boolean }
interface Photo { id: string; entry_id: string | null }
interface EditorDraft { report: SavedIncomeReport; entries: EditableIncomeEntry[]; offering: string; treasurer: string; presbyter: string; pending?: IncomeReportPayload }
interface PersonForm { index: number; name: string; tithe: string; promise: string; firstfruits: string; paymentType: string }

const paymentOptions = [{ label: 'Espécie', value: 'Espécie' }, { label: 'Mbway', value: 'Mbway' }, { label: 'Outro', value: 'Outro' }];
const dateLabel = (week: string) => week.split('-').reverse().join('/');
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Could not update this report.';

export function ExistingIncomeReports({ userId, reScan, refreshSignal, onSaved, onBusyChange }: {
  userId: string; reScan: boolean; refreshSignal: number; onSaved: () => void; onBusyChange: (busy: boolean) => void;
}) {
  const [reports, setReports] = useState<ReportOption[]>([]);
  const [folderName, setFolderName] = useState(reScan ? 'Re-Scan' : 'RFS');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<EditorDraft | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [person, setPerson] = useState<PersonForm | null>(null);
  const [personError, setPersonError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [missing, setMissing] = useState<{ name: string; options: string[] } | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const mounted = useRef(true);
  const loadingSequence = useRef(0);
  const draftKey = useCallback((week: string) => `income-report-edit:${userId}:${reScan ? 're-scan' : 'scan'}:${week}`, [userId, reScan]);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onBusyChange(busy); return () => onBusyChange(false); }, [busy, onBusyChange]);
  useEffect(() => {
    if (draft) void AsyncStorage.setItem(draftKey(draft.report.week_start), JSON.stringify(draft));
  }, [draft, draftKey]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const result = await incomeRequest<{ reports: ReportOption[]; folderName: string }>('income-reports', { action: 'list', reScan });
      if (mounted.current) { setReports(result.reports); setFolderName(result.folderName); }
    } catch (error) { if (mounted.current) setMessage(errorText(error)); }
    finally { if (mounted.current) setLoading(false); }
  }, [reScan]);
  useEffect(() => { void loadReports(); }, [loadReports, refreshSignal]);

  async function selectWeek(week: string, discard = false) {
    const sequence = ++loadingSequence.current;
    setBusy(true);
    setOpen(false);
    setMessage(null);
    setMissing(null);
    try {
      const result = await incomeRequest<{ report: SavedIncomeReport; photos: Photo[] }>('income-reports', { action: 'get', reScan, weekStart: week });
      const stored = discard ? null : await AsyncStorage.getItem(draftKey(week));
      const previous: EditorDraft | null = stored ? JSON.parse(stored) : null;
      if (previous && previous.report.revision !== result.report.revision && previous.pending?.commitId !== (result.report as SavedIncomeReport & { last_commit_id?: string }).last_commit_id) {
        Alert.alert('Report changed', 'The saved report changed after your draft was started. Load the latest report and discard this editing draft?', [
          { text: 'Keep draft', style: 'cancel' }, { text: 'Load latest', style: 'destructive', onPress: () => void selectWeek(week, true) },
        ]);
        return;
      }
      if (!mounted.current || sequence !== loadingSequence.current) return;
      setPhotos(result.photos);
      setMappings({});
      setDraft(previous ? { ...previous, report: result.report } : {
        report: result.report, entries: result.report.entries_snapshot, offering: moneyInput(result.report.offering_cents),
        treasurer: result.report.treasurer_name, presbyter: result.report.presbyter_name,
      });
    } catch (error) { if (mounted.current) setMessage(errorText(error)); }
    finally { if (mounted.current && sequence === loadingSequence.current) setBusy(false); }
  }

  function updateDraft(changes: Partial<EditorDraft>) {
    setDraft((current) => current ? { ...current, ...changes, pending: undefined } : current);
    setMissing(null);
    setMessage(null);
  }

  function editPerson(index: number) {
    const entry = draft?.entries[index];
    setPersonError(null);
    setPerson({ index, name: entry?.name ?? '', tithe: entry ? moneyInput(entry.titheCents) : '', promise: entry ? moneyInput(entry.faithPromiseCents) : '',
      firstfruits: entry ? moneyInput(entry.firstfruitsCents) : '', paymentType: entry?.paymentType ?? 'Espécie' });
  }

  function applyPerson() {
    if (!person || !draft) return;
    const tithe = moneyCents(person.tithe), promise = moneyCents(person.promise), firstfruits = moneyCents(person.firstfruits);
    if (!person.name.trim() || tithe === null || promise === null || firstfruits === null || tithe + promise + firstfruits <= 0) {
      setPersonError('Enter a name and at least one valid amount.'); return;
    }
    const old = draft.entries[person.index];
    const entry: EditableIncomeEntry = { ...old, name: person.name.trim(), titheCents: tithe, faithPromiseCents: promise,
      firstfruitsCents: firstfruits, paymentType: person.paymentType,
      annualTemplateName: old?.name === person.name.trim() ? old.annualTemplateName : undefined };
    updateDraft({ entries: person.index < 0 ? [...draft.entries, entry] : draft.entries.map((item, index) => index === person.index ? entry : item) });
    setPerson(null);
  }

  function deletePerson(index: number) {
    if (!draft) return;
    const entry = draft.entries[index];
    if (!entry) return;
    const count = photos.filter((photo) => photo.entry_id === entry.id).length;
    Alert.alert('Delete entry?', `${entry.name}${count ? `\n${count} associated photo${count === 1 ? '' : 's'} will also be removed when you accept the report.` : ''}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => updateDraft({ entries: draft.entries.filter((_, position) => position !== index) }) },
    ]);
  }

  async function preview() {
    if (!draft) return;
    if (!draft.treasurer.trim() || !draft.presbyter.trim()) { setMessage('Enter the Tesoureiro and Presbítero for this report.'); return; }
    const offering = moneyCents(draft.offering, true);
    if (offering === null) { setMessage('Enter a valid Alçadas amount.'); return; }
    setBusy(true);
    setMessage(null);
    try {
      const payload: IncomeReportPayload = { reScan, weekStart: draft.report.week_start, expectedRevision: draft.report.revision,
        entries: draft.entries, offeringCents: offering, treasurerName: draft.treasurer.trim(), presbyterName: draft.presbyter.trim() };
      const annual = await incomeRequest<{ needsNameMatch?: boolean; missingName?: string; templateNames?: string[]; annualTemplateNames?: Record<string, string> }>('income-financials', { ...payload, nameMappings: mappings });
      if (annual.needsNameMatch && annual.missingName) { setMissing({ name: annual.missingName, options: annual.templateNames ?? [] }); return; }
      payload.entries = payload.entries.map((entry) => ({ ...entry, annualTemplateName: annual.annualTemplateNames?.[entry.name] ?? entry.annualTemplateName }));
      const generated = await incomeRequest<IncomePreview>('income-report', { ...payload, previewOnly: true });
      payload.entries = generated.entries;
      payload.commitId = generated.commitId;
      await shareIncomePreview(generated);
      Alert.alert('Accept report changes?', `${dateLabel(payload.weekStart)}\n${folderName}\n\nReplace this report's XLSX/PDF and update this mode's annual workbook?`, [
        { text: 'Keep draft', style: 'cancel' }, { text: 'Accept and save', onPress: () => void save(payload) },
      ]);
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }

  async function save(payload: IncomeReportPayload) {
    if (!draft) return;
    setBusy(true);
    setMissing(null);
    setMessage(null);
    const pending = { ...draft, pending: payload };
    setDraft(pending);
    try {
      await AsyncStorage.setItem(draftKey(payload.weekStart), JSON.stringify(pending));
      const result = await incomeRequest<{ report: SavedIncomeReport }>('income-report', payload);
      setDraft({ ...pending, report: result.report, entries: result.report.entries_snapshot });
      await incomeRequest('onedrive-upload-weekly-report', { weekStart: payload.weekStart, reScan, revision: result.report.revision });
      setDraft(null);
      await AsyncStorage.removeItem(draftKey(payload.weekStart));
      setMessage('Report and annual workbook updated.');
      onSaved();
      await loadReports();
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }

  async function retrySync() {
    if (!draft) return;
    if (draft.pending) { await save(draft.pending); return; }
    setBusy(true);
    try {
      await incomeRequest('onedrive-upload-weekly-report', { weekStart: draft.report.week_start, reScan, revision: draft.report.revision });
      await selectWeek(draft.report.week_start, true);
      setMessage('Report files updated.');
      onSaved();
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }

  const locked = busy || Boolean(draft?.report.sync_pending || draft?.pending);
  const total = draft?.entries.reduce((sum, entry) => sum + entry.titheCents + entry.faithPromiseCents + entry.firstfruitsCents, 0) ?? 0;
  return <View style={styles.section}>
    <View style={styles.headingRow}><Text style={styles.title}>Existing reports</Text><Pressable accessibilityRole="button" disabled={busy || loading} onPress={() => void loadReports()}><Text style={styles.link}>Refresh</Text></Pressable></View>
    <Text style={styles.muted}>{folderName}</Text>
    <Pressable accessibilityRole="combobox" accessibilityLabel="Report date" accessibilityState={{ expanded: open, disabled: busy || loading }} disabled={busy || loading} onPress={() => setOpen(!open)} style={styles.dropdown}>
      <Text style={styles.body}>{draft ? dateLabel(draft.report.week_start) : 'Select report date'}</Text>
      {loading ? <ActivityIndicator color={colors.primary} /> : <Text>{open ? '\u25b4' : '\u25be'}</Text>}
    </Pressable>
    {open ? <ScrollView style={styles.dateList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
      {reports.map((report) => <Pressable key={report.id} accessibilityRole="button" onPress={() => void selectWeek(report.week_start)} style={styles.dateOption}>
        <Text style={styles.body}>{dateLabel(report.week_start)}</Text>{report.sync_pending ? <Text style={styles.muted}>Pending sync</Text> : null}
      </Pressable>)}
      {!reports.length ? <Text style={styles.muted}>No saved reports.</Text> : null}
    </ScrollView> : null}
    {draft ? <>
      <Text style={styles.title}>{dateLabel(draft.report.week_start)}</Text>
      <Field label="Tesoureiro" value={draft.treasurer} onChangeText={(treasurer) => updateDraft({ treasurer })} editable={!locked} autoCapitalize="words" />
      <Field label="Presbítero" value={draft.presbyter} onChangeText={(presbyter) => updateDraft({ presbyter })} editable={!locked} autoCapitalize="words" />
      <View style={styles.headingRow}><Text style={styles.label}>Entries</Text><Text style={styles.label}>{draft.entries.length}</Text></View>
      {draft.entries.map((entry, index) => <View key={entry.id ?? `new-${index}`} style={styles.entry}>
        <View style={styles.headingRow}><Text style={styles.name}>{entry.name}</Text><Text style={styles.label}>{moneyInput(entry.titheCents + entry.faithPromiseCents + entry.firstfruitsCents)} €</Text></View>
        <View style={styles.values}>
          <Amount label="Dízimo" cents={entry.titheCents} /><Amount label="Promessa de fé" cents={entry.faithPromiseCents} /><Amount label="Primícias" cents={entry.firstfruitsCents} />
        </View>
        <View style={styles.headingRow}><Text style={styles.muted}>{entry.paymentType}</Text><View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${entry.name}`} disabled={locked} onPress={() => editPerson(index)} style={styles.textAction}><Text style={[styles.link, locked && styles.disabled]}>Edit</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${entry.name}`} disabled={locked} onPress={() => deletePerson(index)} style={styles.textAction}><Text style={[styles.delete, locked && styles.disabled]}>Delete</Text></Pressable>
        </View></View>
      </View>)}
      <Button label="Add record" variant="secondary" disabled={locked} onPress={() => editPerson(-1)} />
      <Field label="Alçadas" value={draft.offering} onChangeText={(offering) => updateDraft({ offering })} keyboardType="decimal-pad" editable={!locked} />
      <View style={styles.headingRow}><Text style={styles.label}>Total incl. Primícias</Text><Text style={styles.label}>{moneyInput(total + (moneyCents(draft.offering) ?? 0))} €</Text></View>
      {missing ? <IncomeNameMatch name={missing.name} options={missing.options} onSelect={(name) => { setMappings((current) => ({ ...current, [missing.name]: name })); setMissing(null); }} /> : null}
      {draft.report.sync_pending || draft.pending ? <Button label="Retry save" onPress={() => void retrySync()} loading={busy} /> : <Button label="Preview changes" onPress={() => void preview()} loading={busy} />}
      {!draft.report.sync_pending && !draft.pending ? <Button label="Discard edits" variant="ghost" disabled={busy} onPress={() => Alert.alert('Discard edits?', 'Reload the saved database report?', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => void selectWeek(draft.report.week_start, true) },
      ])} /> : null}
    </> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text> : null}
    <Modal visible={person !== null} transparent animationType="slide" onRequestClose={() => setPerson(null)}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}><View style={styles.modal}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.form}>
        <View style={styles.headingRow}><Text style={styles.title}>{person?.index === -1 ? 'Add record' : 'Edit entry'}</Text><Pressable accessibilityRole="button" onPress={() => setPerson(null)} style={styles.textAction}><Text style={styles.link}>Close</Text></Pressable></View>
        {person ? <>
          <Field label="Name" value={person.name} onChangeText={(name) => setPerson({ ...person, name })} autoCapitalize="words" />
          <Field label="Dízimo" value={person.tithe} onChangeText={(tithe) => setPerson({ ...person, tithe })} keyboardType="decimal-pad" />
          <Field label="Promessa de fé" value={person.promise} onChangeText={(promise) => setPerson({ ...person, promise })} keyboardType="decimal-pad" />
          <Field label="Primícias" value={person.firstfruits} onChangeText={(firstfruits) => setPerson({ ...person, firstfruits })} keyboardType="decimal-pad" />
          <Text style={styles.label}>Payment type</Text><SegmentedControl value={person.paymentType} options={paymentOptions} onChange={(paymentType) => setPerson({ ...person, paymentType })} />
          {personError ? <Text style={styles.delete}>{personError}</Text> : null}
          <Button label="Apply to draft" onPress={applyPerson} />
        </> : null}
      </ScrollView></View></KeyboardAvoidingView>
    </Modal>
  </View>;
}

function Amount({ label, cents }: { label: string; cents: number }) {
  return <View style={styles.headingRow}><Text style={styles.muted}>{label}</Text><Text style={styles.body}>{moneyInput(cents)} €</Text></View>;
}

const styles = StyleSheet.create({
  section: { gap: spacing.md, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: colors.border },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { color: colors.text, fontSize: 18, fontWeight: '800', flexShrink: 1 }, label: { color: colors.text, fontWeight: '700' },
  body: { color: colors.text, fontSize: 14, flexShrink: 1 }, muted: { color: colors.textMuted, fontSize: 13, flexShrink: 1 },
  link: { color: colors.primary, fontWeight: '700' }, delete: { color: colors.danger, fontWeight: '700' }, disabled: { opacity: 0.4 },
  dropdown: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, padding: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.surface },
  dateList: { maxHeight: 240, backgroundColor: colors.surface }, dateOption: { minHeight: 48, padding: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.border },
  entry: { paddingVertical: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, gap: spacing.sm },
  name: { color: colors.text, fontWeight: '800', flex: 1 }, values: { gap: spacing.xs },
  actions: { flexDirection: 'row', gap: spacing.md }, textAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  message: { color: colors.text, lineHeight: 20 }, overlay: { flex: 1, justifyContent: 'center', backgroundColor: '#00000066', padding: spacing.lg },
  modal: { maxHeight: '90%', width: '100%', maxWidth: 520, alignSelf: 'center', backgroundColor: colors.surface, borderRadius: radius.sm },
  form: { gap: spacing.md, padding: spacing.lg },
});
