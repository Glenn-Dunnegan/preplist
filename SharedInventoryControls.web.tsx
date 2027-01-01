import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { loadGoogleIdentity, requestGoogleAccess, selectSharedSpreadsheet } from './googleIdentity';
import { useInventory } from './InventoryContext';
import { migrateItems, type PrepItem } from './prepImport';
import { encodeSharedEvent, type SharedInventoryEvent } from './sharedInventoryLog';
import { mergeSharedInventory } from './sharedInventoryMerge';
import { appendSharedInventory, connectSharedInventory, readSharedInventory, SharedSheetError } from './sharedSheets';

const BACKUPS_KEY = '@preplist/shared-backups';

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : 'Sharing failed. Please try again.';
}

type Backup = { items: PrepItem[]; sharedBase: PrepItem[] | null };

async function readBackups(): Promise<Backup[]> {
  const saved = await AsyncStorage.getItem(BACKUPS_KEY);
  if (saved === null) return [];
  const parsed: unknown = JSON.parse(saved);
  if (!Array.isArray(parsed)) throw new Error('The local backup list is invalid.');
  return parsed.map((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null || !('items' in entry) || !('sharedBase' in entry)) {
      throw new Error('The local backup list is invalid.');
    }
    return {
      items: migrateItems(entry.items),
      sharedBase: entry.sharedBase === null ? null : migrateItems(entry.sharedBase),
    };
  });
}

export default function SharedInventoryControls() {
  const { items, sharedBase: base, setSharedInventory, loaded } = useInventory();
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [identityReady, setIdentityReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const pendingRef = useRef<SharedInventoryEvent | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    loadGoogleIdentity().then(() => {
      if (active) setIdentityReady(true);
    }).catch((error: unknown) => {
      if (active) setMessage(messageFor(error));
    });
    return () => { active = false; };
  }, []);

  const start = () => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    return true;
  };
  const finish = () => {
    busyRef.current = false;
    setBusy(false);
  };

  const signIn = async () => {
    if (!start()) return;
    try {
      const accessToken = await requestGoogleAccess();
      await connectSharedInventory(accessToken, selectSharedSpreadsheet);
      setToken(accessToken);
      setMessage(base === null
        ? 'Connected. Load the shared list to edit it, or publish this list if the sheet is empty.'
        : 'Connected. Your local shared-list draft is ready to publish.');
    } catch (error) {
      setMessage(messageFor(error));
    } finally {
      finish();
    }
  };

  const loadShared = async () => {
    if (!start()) return;
    try {
      if (pendingRef.current) throw new Error('A previous publish is unconfirmed. Retry publishing before loading another list.');
      if (!window.confirm('Replace the current list with the shared list? A local backup will be kept on this device.')) return;
      const before = JSON.stringify(itemsRef.current);
      const shared = await readSharedInventory(token);
      const backups = await readBackups();
      if (JSON.stringify(itemsRef.current) !== before) throw new Error('The current list changed while loading. Try again.');
      await AsyncStorage.setItem(BACKUPS_KEY, JSON.stringify([...backups, { items: itemsRef.current, sharedBase: base }]));
      if (JSON.stringify(itemsRef.current) !== before) throw new Error('The current list changed while creating a backup. Try again.');
      setSharedInventory(shared.items, shared.items);
      setMessage(shared.rejected.length
        ? `Shared list loaded. ${shared.rejected.length} conflicting change(s) were not applied; their contents remain in the sheet.`
        : 'Shared list loaded. Changes stay on this device until you publish them.');
    } catch (error) {
      setMessage(messageFor(error));
    } finally {
      finish();
    }
  };

  const restoreBackup = async () => {
    if (!start()) return;
    try {
      if (pendingRef.current) throw new Error('A previous publish is unconfirmed. Retry publishing before restoring a backup.');
      if (!window.confirm('Restore the most recent local backup? The current list will be backed up in its place.')) return;
      const before = JSON.stringify(itemsRef.current);
      const backups = await readBackups();
      const previous = backups.pop();
      if (!previous) throw new Error('There is no local backup to restore.');
      if (JSON.stringify(itemsRef.current) !== before) throw new Error('The current list changed while restoring. Try again.');
      await AsyncStorage.setItem(BACKUPS_KEY, JSON.stringify([...backups, { items: itemsRef.current, sharedBase: base }]));
      if (JSON.stringify(itemsRef.current) !== before) throw new Error('The current list changed while creating a backup. Try again.');
      setSharedInventory(previous.items, previous.sharedBase);
      setMessage('Local backup restored.');
    } catch (error) {
      setMessage(messageFor(error));
    } finally {
      finish();
    }
  };

  const publish = async () => {
    if (!start()) return;
    try {
      let pending = pendingRef.current;
      let shared = await readSharedInventory(token);
      if (!pending) {
        if (base === null && shared.items.length) {
          throw new Error('Load the shared list before publishing. Your current list will be backed up.');
        }
        const eventBase = base ?? [];
        const current = itemsRef.current;
        const preview = mergeSharedInventory(eventBase, current, shared.items);
        if (preview.conflicts.length) throw new Error('Another editor changed the same item. Your changes remain on this device; load the shared list to review them.');
        if (!window.confirm('Publish the current list to the shared Google Sheet?')) return;
        pending = { id: crypto.randomUUID(), base: eventBase, changes: current };
        encodeSharedEvent(pending);
        pendingRef.current = pending;
      }

      if (!shared.appliedIds.includes(pending.id) && !shared.rejected.some(({ event }) => event.id === pending.id)) {
        try {
          await appendSharedInventory(token, pending);
        } catch (error) {
          if (error instanceof SharedSheetError && [400, 401, 403, 429].includes(error.status)) pendingRef.current = null;
          throw error;
        }
        shared = await readSharedInventory(token);
      }
      if (shared.rejected.some(({ event }) => event.id === pending.id)) {
        pendingRef.current = null;
        throw new Error('Another editor changed the same item during publishing. Your changes remain on this device; load the shared list to review them.');
      }
      if (!shared.appliedIds.includes(pending.id)) throw new Error('The publish could not be confirmed. Retry publishing before loading another list.');
      const rebased = mergeSharedInventory(pending.changes, itemsRef.current, shared.items);
      pendingRef.current = null;
      if (rebased.conflicts.length) {
        throw new Error('The list changed during publishing. Your latest changes remain on this device; load the shared list to review them.');
      }
      setSharedInventory(rebased.items, shared.items);
      setMessage('Published to the shared Google Sheet.');
    } catch (error) {
      setMessage(pendingRef.current
        ? `${messageFor(error)} The publish is unconfirmed; retry publishing before loading another list.`
        : messageFor(error));
    } finally {
      finish();
    }
  };

  return (
    <View style={styles.box}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}>
        <Text style={styles.title}>{expanded ? 'Hide shared inventory' : 'Shared inventory'}</Text>
      </Pressable>
      {expanded ? <>
      <Text style={styles.detail}>Google requests access to files you select or create with PrepList. If asked, choose the shared spreadsheet named PrepList Shared Data. Viewers can change a local copy but cannot publish. Earlier versions, including removed items and photos, remain visible in the sheet.</Text>
      {!token ? (
        <View style={styles.actions}>
          <Pressable disabled={!loaded || !identityReady || busy} accessibilityRole="button" onPress={() => void signIn()} style={styles.button}>
            <Text style={styles.buttonText}>Connect Google</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => window.alert("If Google's file picker keeps asking you to sign in or does not respond, third-party cookie blocking may be the cause. Close the picker, try allowing third-party cookies or embedded content for this site in your browser settings, then reload and reconnect. PrepList cannot change this browser setting.")}>
            <Text style={styles.link}>Help connecting</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.actions}>
          <Pressable disabled={!loaded || busy} accessibilityRole="button" onPress={() => void loadShared()} style={styles.button}>
            <Text style={styles.buttonText}>Load shared list</Text>
          </Pressable>
          <Pressable disabled={!loaded || busy} accessibilityRole="button" onPress={() => void publish()} style={styles.button}>
            <Text style={styles.buttonText}>Publish changes</Text>
          </Pressable>
          <Pressable disabled={!loaded || busy} accessibilityRole="button" onPress={() => { setToken(''); setMessage('Disconnected from Google.'); }} style={styles.button}>
            <Text style={styles.buttonText}>Disconnect</Text>
          </Pressable>
        </View>
      )}
      <Pressable disabled={!loaded || busy} accessibilityRole="button" onPress={() => void restoreBackup()}>
        <Text style={styles.link}>Restore local backup</Text>
      </Pressable>
      {message ? <Text accessibilityRole="alert" style={styles.detail}>{message}</Text> : null}
      </> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: 12, marginBottom: 12, borderWidth: 1, borderColor: '#B8C2B9', borderRadius: 12, gap: 8 },
  title: { color: '#20352A', fontSize: 16, fontWeight: '700' },
  detail: { color: '#536459', fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  button: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: '#20352A', borderRadius: 8 },
  buttonText: { color: '#FFF', fontWeight: '700' },
  link: { color: '#20352A', fontWeight: '700', paddingVertical: 6 },
});
