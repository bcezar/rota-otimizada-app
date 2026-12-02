import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ApiError } from '../../src/api/client';
import * as routesApi from '../../src/api/routes';
import * as savedRoutesApi from '../../src/api/savedRoutes';
import type {
  AnonymousOptimizationUsage,
  SavedRouteStopDetails,
  StopLimitExceededDetail,
} from '../../src/api/types';
import { useAuth } from '../../src/auth/AuthContext';
import { OptionSheet } from '../../src/components/OptionSheet';
import { SettingsRow } from '../../src/components/SettingsRow';
import { usePreferences } from '../../src/preferences/PreferencesContext';
import { useStops } from '../../src/stops/StopsContext';
import { hasAtLeastTwoDistinctRouteLocations } from '../../src/stops/routeEligibility';
import { colors } from '../../src/theme/colors';

export default function Otimizar() {
  const { editRoute } = useLocalSearchParams<{ editRoute?: string }>();
  const { token } = useAuth();
  const {
    stops,
    origin,
    setOrigin,
    destination,
    setDestination,
    destinationMode,
    setDestinationMode,
    fixedFirst,
    fixedLast,
    clearStops,
    clearAll,
    setLastResult,
    lastResult,
    resetNavigation,
  } = useStops();
  const preferences = usePreferences();
  const canEditStopAddress = !lastResult || editRoute === 'true';
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [error, setError] = useState('');
  const [guestUsage, setGuestUsage] = useState<AnonymousOptimizationUsage | null>(null);
  const [hasSavedRoutes, setHasSavedRoutes] = useState(false);
  const [destinationSheetVisible, setDestinationSheetVisible] = useState(false);
  const [saveRouteVisible, setSaveRouteVisible] = useState(false);
  const [saveRouteName, setSaveRouteName] = useState('');
  const [isSavingAndCreating, setIsSavingAndCreating] = useState(false);

  useFocusEffect(useCallback(() => {
    let cancelled = false;
    if (token) {
      setGuestUsage(null);
      savedRoutesApi.listSavedRoutes(token)
        .then((savedRoutes) => {
          if (!cancelled) setHasSavedRoutes(savedRoutes.length > 0);
        })
        .catch(() => {
          if (!cancelled) setHasSavedRoutes(false);
        });
      return () => {
        cancelled = true;
      };
    }
    setHasSavedRoutes(false);
    routesApi.getAnonymousOptimizationUsage()
      .then((usage) => {
        if (!cancelled) setGuestUsage(usage);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token]));

  // Pré-preenche a partir das Preferências salvas em Conta, só na primeira
  // vez (StopsContext ainda zerado) — depois disso o usuário edita aqui
  // livremente sem ser sobrescrito.
  useEffect(() => {
    if (!origin && preferences.defaultOrigin) {
      setOrigin(preferences.defaultOrigin);
    }
    if (destinationMode === 'none' && preferences.destinationMode !== 'none') {
      if (preferences.destinationMode === 'custom' && preferences.defaultDestination) {
        setDestination(preferences.defaultDestination);
      }
      setDestinationMode(preferences.destinationMode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const destinationLabel =
    destinationMode === 'return_to_origin'
      ? 'Retornar ao início'
      : destinationMode === 'custom'
        ? destination
        : 'Não especificado';
  const resolvedDestination =
    destinationMode === 'return_to_origin'
      ? origin
      : destinationMode === 'custom'
        ? destination
        : undefined;
  const canOptimizeRoute = hasAtLeastTwoDistinctRouteLocations([
    origin,
    ...stops.map((stop) => stop.address),
    resolvedDestination,
  ]);
  const hasRouteContent = Boolean(
    stops.length || origin.trim() || destination.trim() || destinationMode !== 'none' || lastResult,
  );

  function startNewRoute() {
    clearAll();
    setError('');
    setSaveRouteVisible(false);
    router.setParams({ editRoute: undefined });
  }

  function requestNewRoute() {
    if (!hasRouteContent) {
      startNewRoute();
      return;
    }

    Alert.alert(
      'Criar nova rota?',
      'O que você quer fazer com os endereços atuais?',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Descartar', style: 'destructive', onPress: startNewRoute },
        {
          text: 'Salvar',
          onPress: () => {
            if (!token) {
              Alert.alert(
                'Entre para salvar a rota',
                'As rotas salvas ficam na sua conta e podem ser acessadas em outros dispositivos.',
                [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Entrar', onPress: () => router.push('/login') },
                ],
              );
              return;
            }
            if (!canOptimizeRoute) {
              Alert.alert(
                'Rota incompleta',
                'Adicione pelo menos dois locais diferentes para salvar esta rota.',
              );
              return;
            }
            setSaveRouteName(`Rota ${new Date().toLocaleDateString('pt-BR')}`);
            setSaveRouteVisible(true);
          },
        },
      ],
    );
  }

  function requestClearStops() {
    Alert.alert(
      'Remover todas as paradas?',
      'A partida e o destino final serão mantidos.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Remover',
          style: 'destructive',
          onPress: () => {
            clearStops();
            setError('');
          },
        },
      ],
    );
  }

  async function handleSaveAndCreateNew() {
    if (!token || !saveRouteName.trim() || isSavingAndCreating) return;
    setIsSavingAndCreating(true);
    try {
      const addresses = stops.map((stop) => stop.address);
      const result = await routesApi.optimizeRoute(
        addresses,
        token,
        origin.trim() || undefined,
        resolvedDestination?.trim() || undefined,
        fixedFirst,
        fixedLast,
        stops.map((stop) => stop.id),
      );
      const stopDetails: SavedRouteStopDetails[] = stops.map((stop) => ({
        id: stop.id,
        address: stop.address,
        description: stop.description,
        place_name: stop.placeName,
        client: stop.client,
        tags: stop.tags,
      }));
      await savedRoutesApi.saveRoute(
        saveRouteName.trim(),
        result,
        {
          addresses,
          origin: origin.trim() || undefined,
          destination: resolvedDestination?.trim() || undefined,
          fixed_first: fixedFirst ?? undefined,
          fixed_last: fixedLast ?? undefined,
          stop_ids: stops.map((stop) => stop.id),
        },
        stopDetails,
        destinationMode,
        token,
      );
      setHasSavedRoutes(true);
      startNewRoute();
      Alert.alert('Rota salva', 'A rota foi salva e os campos estão prontos para uma nova rota.');
    } catch (cause) {
      Alert.alert(
        'Não foi possível salvar',
        cause instanceof Error ? cause.message : 'Tente novamente.',
      );
    } finally {
      setIsSavingAndCreating(false);
    }
  }

  async function handleOptimize() {
    if (!canOptimizeRoute) return;
    setError('');
    setIsOptimizing(true);
    try {
      const result = await routesApi.optimizeRoute(
        stops.map((stop) => stop.address),
        token,
        origin.trim() || undefined,
        resolvedDestination?.trim() || undefined,
        fixedFirst,
        fixedLast,
        stops.map((stop) => stop.id),
      );
      resetNavigation();
      setLastResult(result);
      router.setParams({ editRoute: undefined });
      router.navigate('/navegacao');
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        const detail = e.detail as StopLimitExceededDetail;
        setError(`Limite de ${detail.limit} paradas atingido para o seu plano.`);
      } else if (
        e instanceof ApiError &&
        e.status === 429 &&
        typeof e.detail === 'object' &&
        e.detail !== null &&
        'code' in e.detail &&
        e.detail.code === 'DAILY_OPTIMIZATION_LIMIT'
      ) {
        const detail = e.detail as AnonymousOptimizationUsage & { code: string };
        setGuestUsage({
          limit: detail.limit,
          used: detail.used,
          remaining: detail.remaining,
          resets_at: detail.resets_at,
        });
        setError('Você usou as 5 otimizações gratuitas de hoje. Entre ou crie uma conta gratuita para continuar.');
      } else {
        setError(e instanceof ApiError ? e.message : 'Não foi possível otimizar a rota.');
      }
    } finally {
      setIsOptimizing(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Otimizar rota</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Criar nova rota"
          style={styles.newRouteButton}
          disabled={isOptimizing || isSavingAndCreating}
          onPress={requestNewRoute}
        >
          <Ionicons name="add-circle-outline" size={17} color={colors.accent} />
          <Text style={styles.newRouteText}>Nova rota</Text>
        </Pressable>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <SettingsRow
          icon="navigate-outline"
          label="Ponto de Partida"
          value={origin || 'Nenhum selecionado'}
          onPress={() =>
            router.push({
              pathname: '/pick-default-address',
              params: { target: 'origin', scope: 'stops' },
            })
          }
        />
        <SettingsRow
          icon="flag-outline"
          label="Destino Final"
          value={destinationLabel}
          onPress={() => setDestinationSheetVisible(true)}
        />
        <SettingsRow
          icon="add-circle-outline"
          label="Adicionar parada"
          onPress={() => router.push('/add-stop')}
        />
        {token && hasSavedRoutes ? (
          <SettingsRow
            icon="bookmark-outline"
            label="Carregar rota salva"
            onPress={() => router.push('/saved-routes')}
          />
        ) : null}

        <View style={styles.stopsHeader}>
          <Text style={styles.stopsHeaderText}>Paradas adicionadas</Text>
          <View style={styles.stopsCountBadge}>
            <Text style={styles.stopsCountText}>{stops.length}</Text>
          </View>
        </View>

        {stops.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIllustration}>
              <Ionicons name="map-outline" size={38} color={colors.accent} />
              <Ionicons name="location" size={20} color={colors.accent} style={styles.emptyPin} />
            </View>
            <Text style={styles.emptyTitle}>
              {canOptimizeRoute ? 'Sua rota está pronta' : 'Monte sua rota'}
            </Text>
            <Text style={styles.emptyText}>
              {canOptimizeRoute
                ? 'Você já selecionou dois locais diferentes. Toque em “Otimizar rota” para calcular o trajeto.'
                : 'Adicione pelo menos dois locais diferentes. Você pode escolher uma partida e uma parada ou um destino final.'}
            </Text>
          </View>
        ) : (
          stops.map((item) => (
            <View
              key={item.id}
              style={styles.stopCard}
            >
              <Pressable
                accessibilityRole="button"
                style={styles.stopCardMain}
                onPress={() => router.push({ pathname: '/stop-detail', params: { id: item.id } })}
              >
                <Ionicons name="location" size={20} color={colors.accent} />
                <View style={styles.stopMain}>
                  <Text style={styles.stopAddress}>{item.placeName || item.address}</Text>
                  {item.placeName ? (
                    <Text style={styles.stopSubtitle}>{item.address}</Text>
                  ) : null}
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </Pressable>
              {canEditStopAddress ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Editar endereço da parada ${item.placeName || item.address}`}
                  hitSlop={6}
                  style={styles.editAddressButton}
                  onPress={() =>
                    router.push({
                      pathname: '/stop-detail',
                      params: { id: item.id, editAddress: 'true' },
                    })
                  }
                >
                  <Ionicons name="create-outline" size={19} color={colors.accent} />
                </Pressable>
              ) : null}
            </View>
          ))
        )}
        {stops.length > 0 && !canOptimizeRoute ? (
          <View style={styles.routeHint}>
            <Ionicons name="information-circle-outline" size={18} color={colors.textMuted} />
            <Text style={styles.routeHintText}>
              Escolha pelo menos dois locais diferentes para otimizar a rota.
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!token && guestUsage ? (
        <Text style={styles.guestUsage}>
          Visitante · {guestUsage.remaining} de {guestUsage.limit} otimizações restantes hoje
        </Text>
      ) : null}
      {!token && guestUsage?.remaining === 0 ? (
        <Pressable onPress={() => router.push('/login')}>
          <Text style={styles.signupLink}>Entrar ou criar conta gratuita</Text>
        </Pressable>
      ) : null}

      <View style={styles.bottomActions}>
        {stops.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remover todos os endereços das paradas"
            style={styles.removeAllButton}
            disabled={isOptimizing || isSavingAndCreating}
            onPress={requestClearStops}
          >
            <Text style={styles.removeAllText}>Remover todos endereços</Text>
          </Pressable>
        ) : null}
        <Pressable
          style={[styles.optimizeButton, (!canOptimizeRoute || (!token && guestUsage?.remaining === 0)) && styles.buttonDisabled]}
          disabled={!canOptimizeRoute || isOptimizing || (!token && guestUsage?.remaining === 0)}
          onPress={handleOptimize}
        >
          {isOptimizing ? (
            <ActivityIndicator color={colors.onAccent} />
          ) : (
            <Text style={styles.optimizeButtonText}>Otimizar rota</Text>
          )}
        </Pressable>
      </View>

      <Modal
        visible={saveRouteVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !isSavingAndCreating && setSaveRouteVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.saveRouteBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={() => !isSavingAndCreating && setSaveRouteVisible(false)} />
          <View style={styles.saveRouteCard}>
            <Text style={styles.saveRouteTitle}>Salvar rota</Text>
            <Text style={styles.saveRouteDescription}>Dê um nome para encontrar essa rota depois.</Text>
            <TextInput
              autoFocus
              maxLength={100}
              style={styles.saveRouteInput}
              placeholder="Nome da rota"
              placeholderTextColor={colors.textMuted}
              value={saveRouteName}
              onChangeText={setSaveRouteName}
              returnKeyType="done"
              onSubmitEditing={() => void handleSaveAndCreateNew()}
            />
            <Pressable
              style={[styles.saveRouteButton, (!saveRouteName.trim() || isSavingAndCreating) && styles.buttonDisabled]}
              disabled={!saveRouteName.trim() || isSavingAndCreating}
              onPress={() => void handleSaveAndCreateNew()}
            >
              {isSavingAndCreating ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={styles.saveRouteButtonText}>Salvar e criar nova rota</Text>
              )}
            </Pressable>
            <Pressable
              style={styles.saveRouteCancel}
              disabled={isSavingAndCreating}
              onPress={() => setSaveRouteVisible(false)}
            >
              <Text style={styles.saveRouteCancelText}>Cancelar</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <OptionSheet
        visible={destinationSheetVisible}
        onClose={() => setDestinationSheetVisible(false)}
        title="Destino Final"
        options={[
          { label: 'Retornar ao início', onPress: () => setDestinationMode('return_to_origin') },
          {
            label: 'Escolher endereço',
            onPress: () =>
              router.push({
                pathname: '/pick-default-address',
                params: { target: 'destination', scope: 'stops' },
              }),
          },
          { label: 'Não especificado', onPress: () => setDestinationMode('none') },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: 24,
    paddingTop: 60,
    gap: 4,
  },
  title: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
    flex: 1,
    marginBottom: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  newRouteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 4,
  },
  newRouteText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 12,
  },
  stopsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    marginBottom: 8,
  },
  stopsHeaderText: {
    flex: 1,
    minWidth: 0,
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  stopsCountBadge: {
    minWidth: 32,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 9,
  },
  stopsCountText: {
    color: colors.onAccent,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  emptyState: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 24,
    marginTop: 8,
    marginBottom: 12,
  },
  emptyIllustration: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyPin: {
    position: 'absolute',
    right: 13,
    top: 12,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  emptyText: {
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
  },
  routeHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
    marginBottom: 8,
  },
  routeHintText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: 12,
  },
  stopCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  stopCardMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
  },
  editAddressButton: {
    width: 42,
    height: 44,
    marginLeft: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.background,
  },
  stopMain: {
    flex: 1,
    gap: 2,
  },
  stopAddress: {
    color: colors.text,
    fontWeight: '600',
  },
  stopSubtitle: {
    color: colors.textMuted,
    fontSize: 12,
  },
  error: {
    color: colors.danger,
    marginTop: 8,
  },
  guestUsage: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },
  signupLink: { color: colors.accent, fontSize: 13, fontWeight: '600', textAlign: 'center' },
  optimizeButton: {
    backgroundColor: colors.accent,
    borderRadius: 10,
    padding: 14,
    alignItems: 'center',
    marginTop: 0,
  },
  bottomActions: {
    gap: 2,
  },
  removeAllButton: {
    alignSelf: 'center',
    minHeight: 30,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  removeAllText: {
    color: colors.danger,
    fontSize: 13,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  saveRouteBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  saveRouteCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 22,
    gap: 14,
  },
  saveRouteTitle: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  saveRouteDescription: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  saveRouteInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: 16,
  },
  saveRouteButton: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  saveRouteButtonText: {
    color: colors.onAccent,
    fontSize: 15,
    fontWeight: '700',
  },
  saveRouteCancel: {
    alignItems: 'center',
    padding: 8,
  },
  saveRouteCancelText: {
    color: colors.textMuted,
    fontWeight: '600',
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  optimizeButtonText: {
    width: '100%',
    color: colors.onAccent,
    fontWeight: '600',
    fontSize: 16,
    textAlign: 'center',
  },
});
