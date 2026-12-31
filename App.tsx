import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import PhotoImport from './PhotoImport';
import { useInventory } from './InventoryContext';
import { buildPrepList, countForDate, createItem, DAYS, lineCountForDate, localDate, mergePrepList, needed, quantity, validTarget, type PrepItem } from './prepImport';
import { savePrepList } from './savedLists';

export default function App() {
  const router = useRouter();
  const { items, setItems, loaded, loadError, saveError } = useInventory();
  const [newItemName, setNewItemName] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<PrepItem | null>(null);
  const [editError, setEditError] = useState('');
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [date, setDate] = useState(localDate());
  const [savingList, setSavingList] = useState(false);
  const savingListRef = useRef(false);
  const previewItem = items.find((item) => item.id === previewId);

  useEffect(() => {
    const timer = setInterval(() => setDate(localDate()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const addItem = () => {
    const name = newItemName.trim();
    if (!name) return;
    if (items.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      setMessage('That item is already in your list.');
      return;
    }
    const item = createItem(name);
    setItems((current) => [...current, item]);
    setNewItemName('');
    setEditing(item);
    setMessage('');
  };

  const setPhoto = (id: string, photo?: string) => {
    setItems((current) => current.map((item) => item.id === id ? { ...item, photo } : item));
  };

  const pickPhoto = async (id: string, source: 'camera' | 'library') => {
    try {
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.4,
        base64: true,
      };
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setMessage('Allow camera access to take a photo.');
          return;
        }
      }
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset.base64) {
        setMessage('Could not read the selected photo. Please try another image.');
        return;
      }
      setPhoto(id, `data:${asset.mimeType ?? 'image/jpeg'};base64,${asset.base64}`);
      setMessage('');
    } catch (error) {
      console.error('Could not add item photo:', error);
      setMessage('Could not add the photo. Please try again.');
    }
  };

  const choosePhoto = (id: string) => {
    if (Platform.OS === 'web') {
      void pickPhoto(id, 'library');
      return;
    }
    Alert.alert('Item photo', undefined, [
      { text: 'Take photo', onPress: () => void pickPhoto(id, 'camera') },
      { text: 'Choose from library', onPress: () => void pickPhoto(id, 'library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const saveItem = () => {
    if (!editing) return;
    const name = editing.name.trim();
    const unit = editing.unit.trim();
    if (!name || !unit) {
      setEditError('Enter an item name and unit.');
      return;
    }
    if (items.some((item) => item.id !== editing.id && item.name.toLowerCase() === name.toLowerCase())) {
      setEditError('An item with that name already exists.');
      return;
    }
    if (editing.targets.some((target) => !validTarget(target))) {
      setEditError('Targets must be nonnegative numbers with up to three decimal places, or left blank.');
      return;
    }
    setItems((current) => current.map((item) => item.id === editing.id ? { ...editing, name, unit } : item));
    setEditing(null);
    setEditError('');
  };

  const removeItem = (target: PrepItem) => {
    const { id, name } = target;
    const remove = () => {
      setItems((current) => current.filter((item) => item.id !== id));
      setEditing((current) => (current?.id === id ? null : current));
      setEditError('');
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`Remove ${name} from this phone?`)) remove();
    } else {
      Alert.alert('Remove item?', `Remove ${name} from this phone?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: remove },
      ]);
    }
  };

  const startOver = () => {
    if (!items.length) return;
    const clear = () => {
      setItems([]);
      setEditing(null);
      setEditError('');
      setMessage('');
    };
    const prompt = `Remove all ${items.length} item${items.length === 1 ? '' : 's'} from this phone? Saved prep lists are kept.`;
    if (Platform.OS === 'web') {
      if (window.confirm(prompt)) clear();
    } else {
      Alert.alert('Start over?', prompt, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Start over', style: 'destructive', onPress: clear },
      ]);
    }
  };

  const copyPrepList = async () => {
    const result = buildPrepList(items, new Date());
    if ('error' in result) {
      setMessage(result.error);
      return;
    }
    try {
      const copied = await Clipboard.setStringAsync(result.text);
      setMessage(copied ? 'Prep list copied. Paste it into a text or email.' : 'Could not copy the prep list. Check clipboard permissions and try again.');
    } catch (error) {
      console.error('Could not copy prep list:', error);
      setMessage('Could not copy the prep list. Check clipboard permissions and try again.');
    }
  };

  const generatePrepList = async () => {
    if (savingListRef.current) return;
    const now = new Date();
    const result = buildPrepList(items, now);
    if ('error' in result) {
      setMessage(result.error);
      return;
    }
    savingListRef.current = true;
    setSavingList(true);
    try {
      await savePrepList(result.text, now);
      setMessage('');
      router.push('/saved');
    } catch (error) {
      console.error('Could not save prep list:', error);
      setMessage('Could not save the prep list. Check storage and try again.');
    } finally {
      savingListRef.current = false;
      setSavingList(false);
    }
  };

  const today = new Date();
  const dayIndex = today.getDay();
  const dayName = DAYS[dayIndex];

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>KITCHEN</Text>
          <Text style={styles.title}>Prep List</Text>
          <Text style={styles.subtitle}>{dayName} · {date} · Saved on this phone</Text>
          <Text accessibilityLiveRegion="polite" style={styles.itemCount}>{items.length} {items.length === 1 ? 'item' : 'items'} on the list</Text>
          <View style={styles.headerActions}>
            <Pressable disabled={!loaded} accessibilityRole="button" onPress={() => {
              if (!items.length) {
                setMessage('Add items before starting the checklist.');
                return;
              }
              setMessage('');
              router.push('/checklist');
            }} style={styles.checklistButton}>
              <Text style={styles.checklistButtonText}>Start checklist</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => router.push('/saved')}>
              <Text style={styles.link}>Saved prep lists</Text>
            </Pressable>
            <Pressable disabled={!loaded || !items.length} accessibilityRole="button" onPress={startOver}>
              <Text style={[styles.link, styles.error, !items.length && styles.disabledText]}>Start over</Text>
            </Pressable>
          </View>
        </View>

        {loadError ? <Text accessibilityRole="alert" style={styles.error}>{loadError}</Text> : null}
        {saveError ? <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text> : null}
        <View style={styles.addRow}>
          <TextInput
            accessibilityLabel="New inventory item name"
            value={newItemName}
            onChangeText={setNewItemName}
            onSubmitEditing={addItem}
            editable={loaded}
            placeholder="Add an inventory item"
            placeholderTextColor="#8A9188"
            returnKeyType="done"
            style={styles.nameInput}
          />
          <Pressable disabled={!loaded} accessibilityRole="button" accessibilityLabel="Add inventory item" onPress={addItem} style={styles.addButton}>
            <Text style={styles.addButtonText}>Add</Text>
          </Pressable>
        </View>

        <PhotoImport disabled={!loaded} onImport={(imported) => {
          setItems((current) => mergePrepList(current, imported));
          setMessage('Photo items added. Set a unit and targets for the days you need.');
        }} />
        {message ? <Text accessibilityRole="alert" style={styles.message}>{message}</Text> : null}
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={<Text style={styles.emptyText}>Add an item, then set its unit and targets for the days you need.</Text>}
          renderItem={({ item }) => {
            const onHand = countForDate(item, date);
            const onLine = lineCountForDate(item, date);
            const prep = needed(item.targets[dayIndex], onHand);
            return (
              <View style={styles.itemRow}>
                <View style={styles.itemHeading}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={item.photo ? `View photo of ${item.name}` : `Add photo of ${item.name}`}
                    onPress={() => item.photo ? setPreviewId(item.id) : choosePhoto(item.id)}
                    style={styles.photoButton}
                  >
                    {item.photo ? <Image source={{ uri: item.photo }} style={styles.photo} /> : <Text style={styles.photoPlaceholder}>+ Photo</Text>}
                  </Pressable>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${item.name}`} onPress={() => { setEditing({ ...item, targets: [...item.targets] }); setEditError(''); }}>
                    <Text style={styles.link}>Edit</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${item.name}`} onPress={() => removeItem(item)}>
                    <Text style={[styles.link, styles.error]}>Delete</Text>
                  </Pressable>
                </View>
                <Text style={styles.detail}>Target: {item.unit && quantity(item.targets[dayIndex]) !== null ? `${item.targets[dayIndex]} ${item.unit}` : 'Not set'}</Text>
                <View style={styles.countRow}>
                  <Text style={styles.detail}>On hand</Text>
                  <TextInput
                    accessibilityLabel={`On hand for ${item.name}`}
                    value={onHand}
                    onChangeText={(value) => {
                      const countDate = localDate();
                      setDate(countDate);
                      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, onHand: value, countDate } : entry));
                    }}
                    keyboardType="decimal-pad"
                    placeholder="Count"
                    style={styles.amountInput}
                  />
                  <Text style={styles.detail}>{item.unit}</Text>
                </View>
                {onLine !== '' ? <Text style={styles.detail}>On the line: {onLine} {item.unit} (reference only)</Text> : null}
                <Text style={styles.prep}>{prep === null || !item.unit ? 'Prep: check target and count' : `Prep: ${prep} ${item.unit}`}</Text>
              </View>
            );
          }}
        />
        <Pressable disabled={!loaded || savingList} accessibilityRole="button" onPress={() => void generatePrepList()} style={styles.generateButton}>
          <Text style={styles.copyButtonText}>{savingList ? 'Saving...' : 'Generate & save prep list'}</Text>
        </Pressable>
        <Pressable disabled={!loaded} accessibilityRole="button" onPress={() => void copyPrepList()} style={styles.copyButton}>
          <Text style={styles.copyButtonText}>Copy prep list</Text>
        </Pressable>
      </KeyboardAvoidingView>

      <Modal visible={!!previewItem?.photo} transparent animationType="fade" onRequestClose={() => setPreviewId(null)}>
        {previewItem?.photo && (
          <View style={styles.modalBackdrop}>
            <Text style={styles.modalTitle}>{previewItem.name}</Text>
            <Image source={{ uri: previewItem.photo }} style={styles.previewImage} resizeMode="contain" />
            <View style={styles.modalActions}>
              <Pressable accessibilityRole="button" onPress={() => { setPreviewId(null); choosePhoto(previewItem.id); }} style={styles.modalButton}>
                <Text style={styles.modalButtonText}>Change</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => { setPhoto(previewItem.id, undefined); setPreviewId(null); }} style={styles.modalButton}>
                <Text style={styles.modalButtonText}>Remove</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => setPreviewId(null)} style={[styles.modalButton, styles.modalClose]}>
                <Text style={styles.modalButtonText}>Close</Text>
              </Pressable>
            </View>
          </View>
        )}
      </Modal>

      <Modal visible={editing !== null} animationType="slide" onRequestClose={() => { setEditing(null); setEditError(''); }}>
        <SafeAreaView style={styles.safeArea}>
          <ScrollView contentContainerStyle={styles.editor} keyboardShouldPersistTaps="handled">
            <Text style={styles.editorTitle}>Item settings</Text>
            <Text style={styles.detail}>Set a unit and targets for the days you need. Blank days remain unset; use 0 when none is needed.</Text>
            <Text style={styles.label}>Item name</Text>
            <TextInput accessibilityLabel="Item name" value={editing?.name ?? ''} onChangeText={(name) => setEditing((current) => current ? { ...current, name } : current)} style={styles.nameInput} />
            <Text style={styles.label}>Unit (for example, pans or pounds)</Text>
            <TextInput accessibilityLabel="Unit" value={editing?.unit ?? ''} onChangeText={(unit) => setEditing((current) => current ? { ...current, unit } : current)} style={styles.nameInput} />
            {editing?.note ? <Text style={styles.detail}>Previous or scanned amount: {editing.note}</Text> : null}
            {DAYS.map((day, index) => (
              <View key={day} style={styles.targetRow}>
                <Text style={styles.label}>{day}</Text>
                <TextInput
                  accessibilityLabel={`${day} target`}
                  value={editing?.targets[index] ?? ''}
                  onChangeText={(value) => setEditing((current) => current ? { ...current, targets: current.targets.map((target, i) => i === index ? value : target) } : current)}
                  keyboardType="decimal-pad"
                  placeholder="Target"
                  style={styles.amountInput}
                />
              </View>
            ))}
            {editError ? <Text accessibilityRole="alert" style={styles.error}>{editError}</Text> : null}
            <Pressable accessibilityRole="button" onPress={saveItem} style={styles.copyButton}><Text style={styles.copyButtonText}>Save settings</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => { setEditing(null); setEditError(''); }} style={styles.secondaryButton}><Text style={styles.link}>Cancel</Text></Pressable>
            <Pressable accessibilityRole="button" onPress={() => editing && removeItem(editing)} style={styles.secondaryButton}><Text style={styles.error}>Remove item</Text></Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F4F1E8' },
  container: { flex: 1, paddingHorizontal: 18 },
  header: { paddingTop: 12, paddingBottom: 18 },
  eyebrow: { color: '#B34A32', fontSize: 12, fontWeight: '800', letterSpacing: 2 },
  title: { color: '#20352A', fontSize: 34, fontWeight: '800' },
  itemCount: { color: '#20352A', fontSize: 16, fontWeight: '800', marginTop: 2 },
  disabledText: { opacity: 0.4 },
  subtitle: { color: '#69766D', fontSize: 14 },
  headerActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  checklistButton: { backgroundColor: '#20352A', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 11 },
  checklistButtonText: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  addRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  nameInput: { flex: 1, minHeight: 52, borderRadius: 12, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#DDD9CC', color: '#20352A', paddingHorizontal: 15, fontSize: 16 },
  addButton: { minWidth: 68, minHeight: 52, borderRadius: 12, backgroundColor: '#20352A', alignItems: 'center', justifyContent: 'center' },
  addButtonText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  listContent: { paddingBottom: 12 },
  itemRow: { marginBottom: 8, padding: 14, borderRadius: 14, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E5E1D5', gap: 6 },
  itemHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  photoButton: { width: 52, height: 52, marginRight: 10, borderRadius: 10, overflow: 'hidden', backgroundColor: '#F7F5ED', borderWidth: 1, borderColor: '#DDD9CC', alignItems: 'center', justifyContent: 'center' },
  photo: { width: '100%', height: '100%' },
  photoPlaceholder: { color: '#69766D', fontSize: 12 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.88)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  modalTitle: { color: '#FFF', fontSize: 22, fontWeight: '800', marginBottom: 16 },
  previewImage: { width: '100%', maxWidth: 480, aspectRatio: 1 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  modalButton: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 10, backgroundColor: '#69766D' },
  modalClose: { backgroundColor: '#B34A32' },
  modalButtonText: { color: '#FFF', fontSize: 16, fontWeight: '700' },
  itemName: { flex: 1, color: '#20352A', fontSize: 17, fontWeight: '700' },
  detail: { color: '#536459', fontSize: 15, lineHeight: 21 },
  countRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  amountInput: { width: 110, minHeight: 46, borderRadius: 10, backgroundColor: '#F7F5ED', borderWidth: 1, borderColor: '#DDD9CC', color: '#20352A', textAlign: 'center', fontSize: 16 },
  prep: { color: '#B34A32', fontWeight: '700', fontSize: 15 },
  emptyText: { color: '#69766D', textAlign: 'center', paddingVertical: 36, fontSize: 15 },
  copyButton: { minHeight: 56, marginBottom: 12, borderRadius: 14, backgroundColor: '#B34A32', alignItems: 'center', justifyContent: 'center' },
  generateButton: { minHeight: 52, marginBottom: 8, borderRadius: 14, backgroundColor: '#20352A', alignItems: 'center', justifyContent: 'center' },
  copyButtonText: { color: '#FFF', fontSize: 18, fontWeight: '800' },
  message: { color: '#20352A', fontSize: 14, marginBottom: 10 },
  error: { color: '#A12A1C', fontSize: 15 },
  link: { color: '#20352A', fontSize: 16, fontWeight: '700', padding: 8 },
  editor: { flexGrow: 1, padding: 20, gap: 10 },
  editorTitle: { color: '#20352A', fontSize: 28, fontWeight: '800' },
  label: { color: '#20352A', fontWeight: '700', fontSize: 15 },
  targetRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  secondaryButton: { alignItems: 'center', padding: 10 },
});
