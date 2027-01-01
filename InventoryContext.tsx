import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { type PrepItem } from './prepImport';
import { parseInventory, serializeInventory, type InventoryState } from './inventoryStorage';

const STORAGE_KEY = '@preplist/items';

type InventoryContextValue = {
  items: PrepItem[];
  setItems: Dispatch<SetStateAction<PrepItem[]>>;
  sharedBase: PrepItem[] | null;
  setSharedInventory: (items: PrepItem[], sharedBase: PrepItem[] | null) => void;
  loaded: boolean;
  loadError: string;
  saveError: string;
};

const InventoryContext = createContext<InventoryContextValue | null>(null);

export function InventoryProvider({ children }: { children: ReactNode }) {
  const [inventory, setInventory] = useState<InventoryState>({ items: [], sharedBase: null });
  const setItems = useCallback<Dispatch<SetStateAction<PrepItem[]>>>((update) => {
    setInventory((current) => ({
      ...current,
      items: typeof update === 'function' ? update(current.items) : update,
    }));
  }, []);
  const setSharedInventory = useCallback((items: PrepItem[], sharedBase: PrepItem[] | null) => {
    setInventory({ items, sharedBase });
  }, []);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const writeQueue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const loadItems = async () => {
      try {
        const saved = await AsyncStorage.getItem(STORAGE_KEY);
        if (saved !== null) setInventory(parseInventory(JSON.parse(saved)));
        setLoaded(true);
      } catch (error) {
        console.error('Could not load inventory:', error);
        setLoadError('Your saved list could not be loaded. Reload the app before making changes.');
      }
    };
    void loadItems();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    writeQueue.current = writeQueue.current.then(async () => {
      await AsyncStorage.setItem(STORAGE_KEY, serializeInventory(inventory));
      setSaveError('');
    }).catch((error: unknown) => {
      console.error('Could not save inventory:', error);
      setSaveError('Your changes could not be saved to this phone. Check storage and try again.');
    });
  }, [inventory, loaded]);

  return (
    <InventoryContext.Provider value={{ ...inventory, setItems, setSharedInventory, loaded, loadError, saveError }}>
      {children}
    </InventoryContext.Provider>
  );
}

export function useInventory(): InventoryContextValue {
  const inventory = useContext(InventoryContext);
  if (!inventory) throw new Error('InventoryProvider is missing.');
  return inventory;
}
