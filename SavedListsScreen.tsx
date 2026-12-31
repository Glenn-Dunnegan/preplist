import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { type SavedList } from './prepImport';
import { loadSavedLists } from './savedLists';

export default function SavedListsScreen() {
  const router = useRouter();
  const [lists, setLists] = useState<SavedList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    setError('');
    void loadSavedLists().then((saved) => {
      if (active) setLists(saved);
    }).catch((reason: unknown) => {
      console.error('Could not load saved prep lists:', reason);
      if (active) setError('Could not load saved prep lists. Return to inventory and try again.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []));

  const copyList = async (text: string) => {
    try {
      const copied = await Clipboard.setStringAsync(text);
      setMessage(copied ? 'Prep list copied.' : 'Could not copy the prep list. Check clipboard permissions and try again.');
    } catch (reason) {
      console.error('Could not copy saved prep list:', reason);
      setMessage('Could not copy the prep list. Check clipboard permissions and try again.');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <Pressable accessibilityRole="button" onPress={() => router.canGoBack() ? router.back() : router.replace('/')}>
          <Text style={styles.link}>Back to inventory</Text>
        </Pressable>
        <Text style={styles.title}>Saved prep lists</Text>
        <Text style={styles.detail}>Saved on this device, newest first.</Text>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        {message ? <Text accessibilityRole="alert" style={styles.detail}>{message}</Text> : null}
        {loading ? <ActivityIndicator /> : !error && (
          <FlatList
            data={lists}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            ListEmptyComponent={<Text style={styles.detail}>No saved prep lists yet. Generate one from your inventory.</Text>}
            renderItem={({ item }) => (
              <View style={styles.card}>
                <Text style={styles.timestamp}>{new Date(item.createdAt).toLocaleString()}</Text>
                <Text selectable style={styles.listText}>{item.text}</Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Copy prep list from ${new Date(item.createdAt).toLocaleString()}`} onPress={() => void copyList(item.text)}>
                  <Text style={styles.link}>Copy list</Text>
                </Pressable>
              </View>
            )}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#F4F1E8' },
  container: { flex: 1, paddingHorizontal: 18, paddingTop: 12 },
  title: { color: '#20352A', fontSize: 28, fontWeight: '800', marginBottom: 4 },
  detail: { color: '#536459', fontSize: 15, lineHeight: 22, marginBottom: 12 },
  error: { color: '#A12A1C', fontSize: 15, marginBottom: 12 },
  link: { color: '#20352A', fontSize: 16, fontWeight: '700', paddingVertical: 10 },
  list: { paddingBottom: 20 },
  card: { marginBottom: 10, padding: 14, borderRadius: 14, backgroundColor: '#FFF', borderWidth: 1, borderColor: '#E5E1D5' },
  timestamp: { color: '#69766D', fontSize: 14, marginBottom: 8 },
  listText: { color: '#20352A', fontSize: 16, lineHeight: 23 },
});
