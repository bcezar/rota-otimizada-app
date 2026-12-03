import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useAddressBook } from '../src/addressBook/AddressBookContext';
import * as routesApi from '../src/api/routes';
import type { AddressValidationCandidate } from '../src/api/types';
import { AddressValidationReview } from '../src/components/AddressValidationReview';
import { SafeAreaScreen } from '../src/components/SafeAreaScreen';
import { useDebouncedValue } from '../src/hooks/useDebouncedValue';
import { useDeviceLocationHint } from '../src/hooks/useDeviceLocationHint';
import { confirmAddressCandidate, createAddressReviewRows, validateAddressRows, type AddressReviewRow } from '../src/importAddresses/review';
import { usePreferences } from '../src/preferences/PreferencesContext';
import { useStops } from '../src/stops/StopsContext';
import { colors } from '../src/theme/colors';

export default function AddStop() {
  const {
    addStop,
    stops,
    isHydrated,
    origin,
    destination,
    locationHint,
    setLocationHint,
    setInitialLocationHint,
  } = useStops();
  const { defaultOrigin, defaultDestination } = usePreferences();
  const deviceLocationHint = useDeviceLocationHint();
  const { addresses: savedAddresses } = useAddressBook();
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState('');
  const [review, setReview] = useState<AddressReviewRow[]>([]);
  const debouncedQuery = useDebouncedValue(query, 400);
  const initialReferenceAddress =
    stops[stops.length - 1]?.address.trim() ||
    origin.trim() ||
    defaultOrigin.trim() ||
    destination.trim() ||
    defaultDestination.trim();
  // While a route already has stops, continue suggestions from its latest
  // geocoded stop; device location is the initial fallback for a new route.
  const searchLocationHint = stops.length > 0
    ? locationHint ?? deviceLocationHint
    : deviceLocationHint ?? locationHint;

  useSpeechRecognitionEvent('start', () => {
    setIsListening(true);
    setError('');
  });
  useSpeechRecognitionEvent('end', () => setIsListening(false));
  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results[0]?.transcript.trim();
    if (event.isFinal && transcript) setQuery(transcript);
  });
  useSpeechRecognitionEvent('error', (event) => {
    setIsListening(false);
    if (event.error === 'not-allowed') {
      setError('Permita o acesso ao microfone e ao reconhecimento de voz para ditar.');
    } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
      setError('Não foi possível reconhecer a fala. Tente novamente.');
    }
  });

  useEffect(() => {
    if (!isHydrated || locationHint || !initialReferenceAddress) return;
    let cancelled = false;
    routesApi
      .geocode(initialReferenceAddress)
      .then((coordinates) => {
        if (!cancelled) {
          setInitialLocationHint({ lat: coordinates.lat, lng: coordinates.lng });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // The initial hint setter only fills an empty hint; later selections replace it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialReferenceAddress, isHydrated]);

  useEffect(() => {
    if (!isHydrated) return;
    const trimmed = debouncedQuery.trim();
    if (trimmed.length < 3) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    routesApi
      .autocomplete(trimmed, searchLocationHint)
      .then((res) => {
        if (!cancelled) setSuggestions(res.suggestions);
      })
      .catch(() => {
        if (!cancelled) setSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, isHydrated, searchLocationHint]);

  async function reviewAddress(address: string) {
    setError('');
    setIsConfirming(true);
    try {
      const rows = createAddressReviewRows([{ address, description: '' }]);
      setReview(rows.map((row) => ({ ...row, status: 'checking' })));
      setReview(await validateAddressRows(rows, searchLocationHint));
    } catch {
      setError('Não foi possível verificar esse endereço. Tente novamente.');
    } finally {
      setIsConfirming(false);
    }
  }

  function confirmCandidate(id: string, candidate: AddressValidationCandidate) {
    const row = review.find((item) => item.id === id);
    if (!row) return;
    const confirmed = confirmAddressCandidate(row, candidate);
    addStop(confirmed.address);
    setLocationHint(candidate.coordinates);
    router.back();
  }

  async function handleVoiceInput() {
    if (isListening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }

    setError('');
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        setError('Permita o acesso ao microfone e ao reconhecimento de voz para ditar.');
        return;
      }
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
        setError('O reconhecimento de voz não está disponível neste aparelho.');
        return;
      }

      Keyboard.dismiss();
      ExpoSpeechRecognitionModule.start({
        lang: 'pt-BR',
        interimResults: true,
        continuous: false,
      });
    } catch {
      setIsListening(false);
      setError('Não foi possível iniciar o ditado. Tente novamente.');
    }
  }

  function handleSavedAddressPress() {
    if (savedAddresses.length === 0) {
      setError('Nenhum endereço salvo ainda.');
      return;
    }
    router.push('/pick-saved-address');
  }

  const showSuggestions = query.trim().length >= 3;

  return (
    <SafeAreaScreen style={styles.container}>
      <Text style={styles.title}>Adicionar parada</Text>
      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          placeholder="Digite um endereço"
          placeholderTextColor={colors.textMuted}
          autoFocus
          value={query}
          onChangeText={(value) => { setQuery(value); setReview([]); }}
          onSubmitEditing={() => query.trim() && void reviewAddress(query.trim())}
        />
        {Platform.OS !== 'web' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isListening ? 'Parar ditado' : 'Ditar endereço'}
            accessibilityState={{ selected: isListening }}
            style={[styles.voiceButton, isListening && styles.voiceButtonActive]}
            onPress={() => void handleVoiceInput()}
          >
            <Ionicons
              name={isListening ? 'stop' : 'mic-outline'}
              size={22}
              color={isListening ? colors.onAccent : colors.accent}
            />
          </Pressable>
        ) : null}
      </View>
      {isListening ? (
        <Text accessibilityLiveRegion="polite" style={styles.voiceStatus}>
          Ouvindo… toque no botão para encerrar.
        </Text>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {isConfirming ? <ActivityIndicator style={styles.loading} /> : null}

      {review.length ? (
        <AddressValidationReview
          rows={review}
          disabled={isConfirming}
          onAddressChange={(id, address) => setReview((current) => current.map((row) => row.id === id ? { ...row, address, status: 'pending', candidates: [], confirmedCoordinates: undefined } : row))}
          onRetry={(id) => {
            const row = review.find((item) => item.id === id);
            if (!row) return;
            setReview((current) => current.map((item) => item.id === id ? { ...item, status: 'checking' } : item));
            void validateAddressRows([row], searchLocationHint).then((validated) => setReview((current) => current.map((item) => item.id === id ? validated[0] : item)));
          }}
          onConfirm={confirmCandidate}
          onRemove={() => { setReview([]); setQuery(''); }}
          onEditConfirmed={() => setReview([])}
        />
      ) : null}

      {showSuggestions && !review.length ? (
        <View>
          {suggestions.map((item, index) => (
            <Pressable
              key={`${item}-${index}`}
              style={styles.suggestion}
              onPress={() => { setQuery(item); void reviewAddress(item); }}
            >
              <Text style={styles.suggestionText}>{item}</Text>
            </Pressable>
          ))}
        </View>
      ) : !review.length ? (
        <View style={styles.optionsGrid}>
          <Pressable
            style={styles.optionButton}
            onPress={() => router.push('/pick-location')}
          >
            <Ionicons name="map-outline" size={22} color={colors.accent} />
            <Text style={styles.optionButtonText}>Mapa</Text>
          </Pressable>
          <Pressable
            style={styles.optionButton}
            onPress={() => router.push('/add-stops-batch')}
          >
            <Ionicons name="list-outline" size={22} color={colors.accent} />
            <Text style={styles.optionButtonText}>Lote</Text>
          </Pressable>
          <Pressable style={styles.optionButton} onPress={handleSavedAddressPress}>
            <Ionicons name="bookmark-outline" size={22} color={colors.accent} />
            <Text style={styles.optionButtonText}>Lista de endereços</Text>
          </Pressable>
          <Pressable
            style={styles.optionButton}
            onPress={() => router.push('/(tabs)/importar')}
          >
            <Ionicons name="cloud-upload-outline" size={22} color={colors.accent} />
            <Text style={styles.optionButtonText}>Importar</Text>
          </Pressable>
        </View>
      ) : null}

      {!review.length && query.trim().length >= 3 ? (
        <Pressable style={styles.verifyButton} disabled={isConfirming} onPress={() => void reviewAddress(query.trim())}>
          <Text style={styles.verifyButtonText}>Verificar endereço digitado</Text>
        </Pressable>
      ) : null}

      <Pressable style={styles.cancelButton} onPress={() => router.back()}>
        <Text style={styles.cancelButtonText}>Voltar</Text>
      </Pressable>
    </SafeAreaScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.background,
    paddingHorizontal: 24,
    paddingVertical: 12,
    gap: 12,
  },
  title: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.text,
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  voiceButton: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  voiceButtonActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  voiceStatus: {
    color: colors.accent,
    fontSize: 13,
    textAlign: 'center',
  },
  error: {
    color: colors.danger,
  },
  loading: {
    marginTop: 4,
  },
  suggestion: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  suggestionText: {
    color: colors.text,
  },
  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  optionButton: {
    width: '47%',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 18,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionButtonText: {
    width: '100%',
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  cancelButton: {
    alignItems: 'center',
    padding: 14,
    marginTop: 'auto',
  },
  cancelButtonText: {
    width: '100%',
    color: colors.textMuted,
    fontWeight: '600',
    textAlign: 'center',
  },
  verifyButton: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  verifyButtonText: { color: colors.accent, fontWeight: '600', fontSize: 14 },
});
