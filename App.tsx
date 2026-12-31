import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

type PrepItem = {
  id: string;
  name: string;
  amount: string;
  photo?: string;
};

const STORAGE_KEY = '@preplist/items';

export default function App() {
  const [items, setItems] = useState<PrepItem[]>([]);
  const [newItemName, setNewItemName] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const previewItem = items.find((item) => item.id === previewId);

  useEffect(() => {
    const loadItems = async () => {
      try {
        const savedItems = await AsyncStorage.getItem(STORAGE_KEY);
        if (savedItems) {
          setItems(JSON.parse(savedItems));
        }
      } catch {
        Alert.alert('Could not load', 'Your saved inventory could not be loaded.');
      } finally {
        setLoaded(true);
      }
    };

    void loadItems();
  }, []);

  useEffect(() => {
    if (!loaded) return;

    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)).catch(() => {
      Alert.alert('Could not save', 'Your latest changes could not be saved.');
    });
  }, [items, loaded]);

  const addItem = () => {
    const name = newItemName.trim();
    if (!name) return;

    setItems((current) => [
      ...current,
      { id: `${Date.now()}-${name}`, name, amount: '' },
    ]);
    setNewItemName('');
  };

  const updateAmount = (id: string, amount: string) => {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, amount } : item)),
    );
  };

  const setPhoto = (id: string, photo?: string) => {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, photo } : item)),
    );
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
          Alert.alert('Camera blocked', 'Allow camera access to take a photo.');
          return;
        }
      }

      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? undefined : result.assets[0];
      if (!asset?.base64) return;

      // Stored inline so photos persist with the item and work on web.
      setPhoto(id, `data:${asset.mimeType ?? 'image/jpeg'};base64,${asset.base64}`);
    } catch {
      Alert.alert('Could not add photo', 'Something went wrong picking the photo.');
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

  const removeItem = (id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
  };

  const clearPrepAmounts = () => {
    setItems((current) => current.map((item) => ({ ...item, amount: '' })));
  };

  const copyPrepList = async () => {
    const prepItems = items.filter((item) => item.amount.trim());
    if (prepItems.length === 0) {
      Alert.alert('Nothing to prep', 'Enter an amount for at least one item.');
      return;
    }

    const text = prepItems
      .map((item) => `- ${item.name}: ${item.amount.trim()}`)
      .join('\n');

    await Clipboard.setStringAsync(text);
    Alert.alert('Copied', 'The prep list is ready to paste.');
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>KITCHEN</Text>
            <Text style={styles.title}>Prep List</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear all prep amounts"
            onPress={clearPrepAmounts}
            style={styles.clearButton}
          >
            <Text style={styles.clearButtonText}>Clear amounts</Text>
          </Pressable>
        </View>

        <View style={styles.addRow}>
          <TextInput
            accessibilityLabel="New inventory item name"
            value={newItemName}
            onChangeText={setNewItemName}
            onSubmitEditing={addItem}
            placeholder="Add an inventory item"
            placeholderTextColor="#8A9188"
            returnKeyType="done"
            style={styles.nameInput}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add inventory item"
            onPress={addItem}
            style={({ pressed }) => [
              styles.addButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.addButtonText}>Add</Text>
          </Pressable>
        </View>

        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>Your inventory is empty</Text>
              <Text style={styles.emptyText}>
                Add items above, then enter how much to prep.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.itemRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${item.name}`}
                onPress={() => removeItem(item.id)}
                style={styles.removeButton}
              >
                <Text style={styles.removeButtonText}>×</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  item.photo ? `View photo of ${item.name}` : `Add photo of ${item.name}`
                }
                onPress={() =>
                  item.photo ? setPreviewId(item.id) : choosePhoto(item.id)
                }
                style={styles.photoButton}
              >
                {item.photo ? (
                  <Image source={{ uri: item.photo }} style={styles.photo} />
                ) : (
                  <Text style={styles.photoPlaceholder}>+📷</Text>
                )}
              </Pressable>

              <Text numberOfLines={2} style={styles.itemName}>
                {item.name}
              </Text>

              <TextInput
                accessibilityLabel={`Amount to prep for ${item.name}`}
                value={item.amount}
                onChangeText={(amount) => updateAmount(item.id, amount)}
                placeholder="Amount"
                placeholderTextColor="#A0A69E"
                style={styles.amountInput}
              />
            </View>
          )}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy prep list to clipboard"
          onPress={() => void copyPrepList()}
          style={({ pressed }) => [
            styles.copyButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.copyButtonText}>Copy prep list</Text>
        </Pressable>
      </KeyboardAvoidingView>

      <Modal
        visible={!!previewItem?.photo}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewId(null)}
      >
        {previewItem?.photo && (
          <View style={styles.modalBackdrop}>
            <Text style={styles.modalTitle}>{previewItem.name}</Text>
            <Image
              source={{ uri: previewItem.photo }}
              style={styles.previewImage}
              resizeMode="contain"
            />
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const id = previewItem.id;
                  setPreviewId(null);
                  choosePhoto(id);
                }}
                style={styles.modalButton}
              >
                <Text style={styles.modalButtonText}>Change</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setPhoto(previewItem.id, undefined);
                  setPreviewId(null);
                }}
                style={styles.modalButton}
              >
                <Text style={styles.modalButtonText}>Remove</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPreviewId(null)}
                style={[styles.modalButton, styles.modalClose]}
              >
                <Text style={styles.modalButtonText}>Close</Text>
              </Pressable>
            </View>
          </View>
        )}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F4F1E8',
  },
  container: {
    flex: 1,
    paddingHorizontal: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    paddingBottom: 18,
  },
  eyebrow: {
    color: '#B34A32',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 2,
  },
  title: {
    color: '#20352A',
    fontSize: 34,
    fontWeight: '800',
  },
  clearButton: {
    borderBottomWidth: 1,
    borderBottomColor: '#69766D',
    paddingVertical: 6,
  },
  clearButtonText: {
    color: '#69766D',
    fontSize: 14,
    fontWeight: '700',
  },
  addRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  nameInput: {
    flex: 1,
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DDD9CC',
    color: '#20352A',
    paddingHorizontal: 15,
    fontSize: 16,
  },
  addButton: {
    minWidth: 68,
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: '#20352A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.72,
  },
  listContent: {
    paddingBottom: 12,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 72,
    marginBottom: 8,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E5E1D5',
  },
  removeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeButtonText: {
    color: '#A65A4A',
    fontSize: 24,
    lineHeight: 28,
  },
  photoButton: {
    width: 52,
    height: 52,
    marginRight: 10,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#F7F5ED',
    borderWidth: 1,
    borderColor: '#DDD9CC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  photoPlaceholder: {
    color: '#69766D',
    fontSize: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 16,
  },
  previewImage: {
    width: '100%',
    maxWidth: 480,
    aspectRatio: 1,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  modalButton: {
    paddingVertical: 12,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: '#69766D',
  },
  modalClose: {
    backgroundColor: '#B34A32',
  },
  modalButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  itemName: {
    flex: 1,
    color: '#20352A',
    fontSize: 17,
    fontWeight: '700',
  },
  amountInput: {
    width: 96,
    minHeight: 48,
    marginLeft: 8,
    borderRadius: 10,
    backgroundColor: '#F7F5ED',
    borderWidth: 1,
    borderColor: '#DDD9CC',
    color: '#20352A',
    textAlign: 'center',
    fontSize: 16,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  emptyTitle: {
    color: '#20352A',
    fontSize: 18,
    fontWeight: '800',
  },
  emptyText: {
    marginTop: 6,
    color: '#69766D',
    fontSize: 15,
    textAlign: 'center',
  },
  copyButton: {
    minHeight: 56,
    marginBottom: 12,
    borderRadius: 14,
    backgroundColor: '#B34A32',
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
});
