import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseSavedLists, type SavedList } from './prepImport';

const STORAGE_KEY = '@preplist/saved-lists';

export async function loadSavedLists(): Promise<SavedList[]> {
  const saved = await AsyncStorage.getItem(STORAGE_KEY);
  return saved === null ? [] : parseSavedLists(JSON.parse(saved));
}

export async function savePrepList(text: string, now: Date): Promise<void> {
  const saved = await loadSavedLists();
  const entry: SavedList = {
    id: `${now.getTime()}-${Math.random().toString(36).slice(2)}`,
    createdAt: now.toISOString(),
    text,
  };
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([entry, ...saved]));
}
