import { CryptoDigestAlgorithm, digest } from 'expo-crypto';
import { Platform } from 'react-native';
import 'react-native-get-random-values';

/**
 * Supabase Auth PKCE needs `crypto.subtle.digest('SHA-256', …)`. Hermes lacks WebCrypto,
 * which otherwise falls back to `plain` and breaks GitHub OAuth on native.
 */
export function installWebCryptoPolyfill(): void {
  if (Platform.OS === 'web') return;

  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') return;

  if (!globalThis.crypto) {
    (globalThis as { crypto?: Crypto }).crypto = {} as Crypto;
  }

  globalThis.crypto!.subtle = {
    async digest(algorithm: AlgorithmIdentifier, data: BufferSource): Promise<ArrayBuffer> {
      const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
      if (name !== 'SHA-256') {
        throw new Error(`Unsupported digest algorithm: ${name}`);
      }
      const bytes =
        data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      return digest(CryptoDigestAlgorithm.SHA256, bytes);
    },
  } as SubtleCrypto;
}
