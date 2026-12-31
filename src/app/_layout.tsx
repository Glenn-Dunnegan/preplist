import { Stack } from 'expo-router';
import { InventoryProvider } from '../../InventoryContext';

export default function RootLayout() {
  return <InventoryProvider><Stack screenOptions={{ headerShown: false }} /></InventoryProvider>;
}
