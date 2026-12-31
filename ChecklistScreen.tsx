import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useInventory } from './InventoryContext';
import { countForDate, DAYS, lineCountForDate, localDate, quantity } from './prepImport';

export default function ChecklistScreen() {
  const router = useRouter();
  const { items, setItems, loaded, loadError, saveError } = useInventory();
  const [index, setIndex] = useState(0);
  const [date, setDate] = useState(localDate());
  const [error, setError] = useState('');
  const item = items[index];
  const dayIndex = new Date().getDay();

  useEffect(() => {
    const timer = setInterval(() => setDate(localDate()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const closeChecklist = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const updateCount = (field: 'onHand' | 'onLine', value: string) => {
    if (!item) return;
    const countDate = localDate();
    setDate(countDate);
    setError('');
    setItems((current) => current.map((entry) => {
      if (entry.id !== item.id) return entry;
      return field === 'onHand'
        ? { ...entry, onHand: value, countDate }
        : { ...entry, onLine: value, lineCountDate: countDate };
    }));
  };

  const next = () => {
    if (!item) return;
    const onHand = countForDate(item, date);
    const onLine = lineCountForDate(item, date);
    if ([onHand, onLine].some((value) => value.trim() !== '' && quantity(value) === null)) {
      setError('Use nonnegative numbers with up to three decimal places, or leave a count blank.');
      return;
    }
    setError('');
    if (index === items.length - 1) closeChecklist();
    else setIndex((current) => current + 1);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable accessibilityRole="button" onPress={closeChecklist}>
            <Text style={styles.link}>Back to inventory</Text>
          </Pressable>
          <Text style={styles.title}>Inventory checklist</Text>
          {loadError ? <Text accessibilityRole="alert" style={styles.error}>{loadError}</Text> : null}
          {saveError ? <Text accessibilityRole="alert" style={styles.error}>{saveError}</Text> : null}
          {!loaded && !loadError ? <ActivityIndicator /> : null}
          {loaded && !item ? <Text style={styles.detail}>No items to check. Add items in inventory first.</Text> : null}
          {loaded && item ? (
            <>
              <Text style={styles.progress}>Item {index + 1} of {items.length}</Text>
              <Text style={styles.itemName}>{item.name}</Text>
              {item.photo
                ? <Image accessibilityLabel={`Photo of ${item.name}`} source={{ uri: item.photo }} resizeMode="contain" style={styles.photo} />
                : <View style={styles.photoPlaceholder}><Text style={styles.detail}>No photo added</Text></View>}
              <Text style={styles.detail}>
                {DAYS[dayIndex]} target: {item.unit && quantity(item.targets[dayIndex]) !== null ? `${item.targets[dayIndex]} ${item.unit}` : 'Not set'}
              </Text>
              <Text style={styles.label}>On hand {item.unit ? `(${item.unit})` : ''}</Text>
              <TextInput
                accessibilityLabel={`On hand for ${item.name}`}
                value={countForDate(item, date)}
                onChangeText={(value) => updateCount('onHand', value)}
                keyboardType="decimal-pad"
                placeholder="Count"
                style={styles.input}
              />
              <Text style={styles.label}>On the line {item.unit ? `(${item.unit})` : ''}</Text>
              <TextInput
                accessibilityLabel={`On the line for ${item.name}`}
                value={lineCountForDate(item, date)}
                onChangeText={(value) => updateCount('onLine', value)}
                keyboardType="decimal-pad"
                placeholder="Count"
                style={styles.input}
              />
              <Text style={styles.detail}>Line counts are for reference only and are not included in prep calculations. Leave a count blank if not checked; use 0 for none.</Text>
              {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
              <View style={styles.actions}>
                <Pressable disabled={index === 0} accessibilityRole="button" onPress={() => { setError(''); setIndex((current) => current - 1); }} style={[styles.secondary, index === 0 && styles.disabled]}>
                  <Text style={styles.secondaryText}>Previous</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={next} style={styles.primary}>
                  <Text style={styles.primaryText}>{index === items.length - 1 ? 'Finish checklist' : 'Next item'}</Text>
                </Pressable>
              </View>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F4F1E8' },
  container: { flex: 1 },
  content: { flexGrow: 1, padding: 18, gap: 10 },
  link: { color: '#20352A', fontSize: 16, fontWeight: '700', paddingVertical: 8 },
  title: { color: '#20352A', fontSize: 28, fontWeight: '800' },
  progress: { color: '#B34A32', fontSize: 15, fontWeight: '700' },
  itemName: { color: '#20352A', fontSize: 24, fontWeight: '800' },
  photo: { width: '100%', maxWidth: 420, height: 190, alignSelf: 'center', borderRadius: 12, backgroundColor: '#FFF' },
  photoPlaceholder: { height: 120, borderRadius: 12, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center' },
  detail: { color: '#536459', fontSize: 15, lineHeight: 22 },
  label: { color: '#20352A', fontSize: 16, fontWeight: '700' },
  input: { minHeight: 50, borderRadius: 10, borderWidth: 1, borderColor: '#DDD9CC', backgroundColor: '#FFF', color: '#20352A', paddingHorizontal: 14, fontSize: 18 },
  error: { color: '#A12A1C', fontSize: 15 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  primary: { flex: 1, minHeight: 52, borderRadius: 12, backgroundColor: '#20352A', alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#FFF', fontSize: 16, fontWeight: '800' },
  secondary: { flex: 1, minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: '#B8C2B9', alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#20352A', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.4 },
});
