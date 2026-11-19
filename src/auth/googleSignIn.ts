import { Platform } from 'react-native';

/** Returns a Google ID token, or null when the user cancels the picker. */
export async function requestGoogleIdToken(): Promise<string | null> {
  if (Platform.OS !== 'android') {
    throw new Error('O login com Google está disponível somente no Android nesta versão.');
  }

  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  if (!webClientId) {
    throw new Error('O login com Google ainda não foi configurado neste ambiente.');
  }

  const { GoogleOneTapSignIn } = await import('react-native-nitro-google-signin');
  GoogleOneTapSignIn.configure({ webClientId });
  await GoogleOneTapSignIn.checkPlayServices();

  const result = await GoogleOneTapSignIn.presentExplicitSignIn();
  if (result.type === 'cancelled') return null;
  if (result.type !== 'success' || !result.data?.idToken) {
    throw new Error('Não foi possível obter a credencial da conta Google. Tente novamente.');
  }

  return result.data.idToken;
}
