import { useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createWorker } from 'tesseract.js';
import { parsePrepList, type ImportedItem } from './prepImport';

type Props = {
  disabled: boolean;
  onImport: (items: ImportedItem[]) => void;
};

export default function PhotoImport({ disabled, onImport }: Props) {
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<string | null>(null);

  const readPhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    setStatus('Loading text recognition...');
    let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
    try {
      const base = new URL(`${__DEV__ ? '/' : '/preplist/'}ocr/`, window.location.origin).href.replace(/\/$/, '');
      worker = await createWorker('eng', 1, {
        workerPath: `${base}/worker.min.js`,
        corePath: base,
        langPath: base,
        logger: (progress) => {
          if (progress.status === 'recognizing text') {
            setStatus(`Reading photo... ${Math.round(progress.progress * 100)}%`);
          }
        },
      });
      const result = await worker.recognize(file);
      setReview(result.data.text.trim());
    } catch (reason) {
      console.error('Photo recognition failed:', reason);
      setError('Could not read the photo. Check your connection and try a clear, well-lit picture.');
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch (reason) {
          console.error('Could not stop photo recognition:', reason);
        }
      }
      setBusy(false);
    }
  };

  const importReview = () => {
    const entries = parsePrepList(review ?? '');
    if (!entries.length) {
      setError('Add at least one item to the review before importing.');
      return;
    }
    onImport(entries);
    setError('');
    setReview(null);
  };

  return (
    <View>
      <View style={styles.row}>
        <Pressable disabled={disabled || busy} onPress={() => camera.current?.click()} style={styles.button} accessibilityRole="button">
          <Text style={styles.buttonText}>Take photo</Text>
        </Pressable>
        <Pressable disabled={disabled || busy} onPress={() => library.current?.click()} style={styles.button} accessibilityRole="button">
          <Text style={styles.buttonText}>Choose photo</Text>
        </Pressable>
      </View>
      <input ref={camera} type="file" accept="image/*" capture="environment" onChange={readPhoto} style={{ display: 'none' }} />
      <input ref={library} type="file" accept="image/*" onChange={readPhoto} style={{ display: 'none' }} />
      {busy && <View style={styles.progress}><ActivityIndicator /><Text style={styles.message}>{status}</Text></View>}
      {error && review === null ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {review !== null && <Modal visible animationType="slide" onRequestClose={() => { setReview(null); setError(''); }}>
        <ScrollView contentContainerStyle={styles.modal} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Review photo</Text>
          <Text style={styles.message}>Correct the text below. Put one item per line; use a colon for any notes, like Tomatoes: 2 pans. Notes are saved for reference, not as daily targets. Existing items are not changed.</Text>
          <TextInput
            accessibilityLabel="Review recognized prep list"
            multiline
            value={review ?? ''}
            onChangeText={(text) => setReview((current) => current === null ? null : text)}
            style={styles.review}
            textAlignVertical="top"
          />
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <Pressable onPress={importReview} style={styles.primary} accessibilityRole="button">
            <Text style={styles.primaryText}>Import items</Text>
          </Pressable>
          <Pressable onPress={() => { setReview(null); setError(''); }} style={styles.button} accessibilityRole="button">
            <Text style={styles.buttonText}>Cancel</Text>
          </Pressable>
        </ScrollView>
      </Modal>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  button: { flex: 1, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#B8C2B9', alignItems: 'center' },
  buttonText: { color: '#20352A', fontSize: 15, fontWeight: '700' },
  progress: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 12 },
  message: { color: '#536459', fontSize: 15, lineHeight: 22 },
  error: { color: '#A12A1C', marginBottom: 10, fontSize: 15 },
  modal: { flexGrow: 1, padding: 22, paddingTop: 55, gap: 14, backgroundColor: '#F4F1E8' },
  title: { color: '#20352A', fontSize: 28, fontWeight: '800' },
  review: { minHeight: 250, borderWidth: 1, borderColor: '#DDD9CC', borderRadius: 12, padding: 12, backgroundColor: '#FFF', color: '#20352A', fontSize: 17 },
  primary: { padding: 16, borderRadius: 12, backgroundColor: '#20352A', alignItems: 'center' },
  primaryText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
});
