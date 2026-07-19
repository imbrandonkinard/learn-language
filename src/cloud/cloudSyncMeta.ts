import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'learn-languages:cloud:knownUpdatedAt';

export async function getLastKnownCloudUpdatedAt(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export async function setLastKnownCloudUpdatedAt(updatedAt: string): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, updatedAt);
  } catch {
    /* non-fatal */
  }
}
