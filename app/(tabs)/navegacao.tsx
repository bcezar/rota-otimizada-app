import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Location from 'expo-location';
import * as Print from 'expo-print';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  Share,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, type Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';

import { useAddressBook } from '../../src/addressBook/AddressBookContext';
import * as routesApi from '../../src/api/routes';
import * as savedRoutesApi from '../../src/api/savedRoutes';
import * as feedbackApi from '../../src/api/feedback';
import type { Coordinates, SavedRouteStopDetails } from '../../src/api/types';
import { useAuth } from '../../src/auth/AuthContext';
import { OptionSheet } from '../../src/components/OptionSheet';
import { usePreferences } from '../../src/preferences/PreferencesContext';
import { useStops, type RouteStopStatus } from '../../src/stops/StopsContext';
import { formatRouteText } from '../../src/stops/formatRoute';
import { buildRouteCsv, buildRoutePdfHtml } from '../../src/stops/exportRoute';
import {
  distanceDisplayedOnStop,
  distanceToDestinationDisplayed,
  durationDisplayedOnStop,
  durationToDestinationDisplayed,
  formatRouteDuration,
} from '../../src/stops/routeDistances';
import { mapRouteStopsToLocalStops } from '../../src/stops/routeStopMapping';
import { colors } from '../../src/theme/colors';

const FALLBACK_REGION: Region = {
  latitude: -22.9099,
  longitude: -47.0626,
  latitudeDelta: 0.05,
  longitudeDelta: 0.05,
};

type RoutePanelLevel = 15 | 50 | 96;
type FocusedMapTarget = { type: 'stop'; order: number } | { type: 'origin' | 'destination' };
const ROUTE_PANEL_LEVELS: RoutePanelLevel[] = [15, 50, 96];

function routePanelHeightForLevel(level: RoutePanelLevel, availableHeight: number) {
  const visualPercentage = level === 96 ? 90 : level;
  return availableHeight * visualPercentage / 100;
}

export default function Navegacao() {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [availableHeight, setAvailableHeight] = useState(windowHeight);
  const {
    stops,
    isHydrated,
    origin,
    destination,
    destinationMode,
    fixedFirst,
    fixedLast,
    lastResult,
    locationHint,
    setInitialLocationHint,
    removeStop,
    setLastResult,
    isNavigationStarted,
    activeStopOrder,
    isDestinationActive,
    routeStopStatuses,
    startNavigation,
    restartNavigation,
    selectRouteStop,
    selectRouteDestination,
    markRouteStop,
    resetNavigation,
  } = useStops();
  const { token } = useAuth();
  const { addresses, addAddress, updateAddress } = useAddressBook();
  const { navigationApp, defaultOrigin, defaultDestination } = usePreferences();
  const [currentLocationRegion, setCurrentLocationRegion] = useState<Region | null>(null);
  const [hasLocationPermission, setHasLocationPermission] = useState(false);
  const [mapType, setMapType] = useState<'standard' | 'satellite' | 'hybrid'>('standard');
  const [mapInitialCenterReady, setMapInitialCenterReady] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [polyline, setPolyline] = useState<Coordinates[] | null>(null);
  const [isPolylineLoading, setIsPolylineLoading] = useState(false);
  const [polylineError, setPolylineError] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [deleteVisible, setDeleteVisible] = useState(false);
  const [navigationAppVisible, setNavigationAppVisible] = useState(false);
  const [routeActionsVisible, setRouteActionsVisible] = useState(false);
  const [exportFormatVisible, setExportFormatVisible] = useState(false);
  const [isExportingRoute, setIsExportingRoute] = useState(false);
  const [mapTypeVisible, setMapTypeVisible] = useState(false);
  const [saveRouteVisible, setSaveRouteVisible] = useState(false);
  const [saveRouteName, setSaveRouteName] = useState('');
  const [isSavingRoute, setIsSavingRoute] = useState(false);
  const [completionVisible, setCompletionVisible] = useState(false);
  const [completionStatuses, setCompletionStatuses] = useState<Record<number, RouteStopStatus>>({});
  const [routeRating, setRouteRating] = useState<number | null>(null);
  const [routeFeedbackComment, setRouteFeedbackComment] = useState('');
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [routePanelLevel, setRoutePanelLevel] = useState<RoutePanelLevel>(50);
  const [focusedMapTarget, setFocusedMapTarget] = useState<FocusedMapTarget | null>(null);
  const completionOpacity = useRef(new Animated.Value(0)).current;
  const completionScale = useRef(new Animated.Value(0.94)).current;
  const mapRef = useRef<MapView | null>(null);
  const stopListRef = useRef<ScrollView | null>(null);
  const stopRowOffsets = useRef<Record<number, number>>({});
  const stopIdsByOrder = useMemo(
    () => mapRouteStopsToLocalStops(lastResult?.optimized_route ?? [], stops),
    [lastResult, stops],
  );
  const orderedStops = useMemo(
    () => lastResult?.optimized_route.slice().sort((a, b) => a.order - b.order) ?? [],
    [lastResult],
  );
  const activeStop = orderedStops.find((stop) => stop.order === activeStopOrder) ?? null;
  const nextPendingStop = orderedStops.find((stop) => !routeStopStatuses[stop.order]) ?? null;
  const allStopsResolved = orderedStops.every((stop) => !!routeStopStatuses[stop.order]);
  const completionVisitedCount = Object.values(completionStatuses).filter((status) => status === 'visited').length;
  const completionSkippedCount = Object.values(completionStatuses).filter((status) => status === 'failed').length;
  const activeLocalStop = activeStop ? stops.find((stop) => stop.id === stopIdsByOrder[activeStop.order]) : null;
  const focusedMapStop = focusedMapTarget?.type === 'stop'
    ? orderedStops.find((stop) => stop.order === focusedMapTarget.order) ?? null
    : null;
  const focusedMapLocalStop = focusedMapStop
    ? stops.find((stop) => stop.id === stopIdsByOrder[focusedMapStop.order])
    : null;
  const activeDestination = isNavigationStarted && isDestinationActive && !!lastResult?.destination;
  const compactSelectedEndpoint = routePanelLevel === 15
    ? focusedMapTarget?.type === 'origin' || focusedMapTarget?.type === 'destination'
      ? focusedMapTarget.type
      : activeDestination
        ? 'destination'
        : null
    : null;
  const routePanelHeight = routePanelHeightForLevel(routePanelLevel, availableHeight);
  const routePanelHeightAnimation = useRef(new Animated.Value(routePanelHeight)).current;
  const fitCompleteRoute = useCallback(() => {
    if (!lastResult || !mapRef.current || !mapReady || routePanelLevel === 96) return;
    const coordinates = [
      ...(lastResult.origin
        ? [{ latitude: lastResult.origin.coordinates.lat, longitude: lastResult.origin.coordinates.lng }]
        : []),
      ...orderedStops.map((stop) => ({
        latitude: stop.coordinates.lat,
        longitude: stop.coordinates.lng,
      })),
      ...(lastResult.destination
        ? [{ latitude: lastResult.destination.coordinates.lat, longitude: lastResult.destination.coordinates.lng }]
        : []),
    ];
    if (!coordinates.length) return;
    mapRef.current.fitToCoordinates(coordinates, {
      edgePadding: {
        top: 70,
        right: 50,
        bottom: Math.min(routePanelHeight, availableHeight * 0.65),
        left: 50,
      },
      animated: true,
    });
  }, [lastResult, mapReady, routePanelLevel, orderedStops, routePanelHeight, availableHeight]);
  const focusCompleteRoute = () => {
    setFocusedMapTarget(null);
    if (routePanelLevel === 96) {
      setRoutePanelLevel(50);
      return;
    }
    fitCompleteRoute();
  };
  const initialReferenceAddress =
    stops[stops.length - 1]?.address.trim() ||
    origin.trim() ||
    defaultOrigin.trim() ||
    destination.trim() ||
    defaultDestination.trim();
  const initialRegion = currentLocationRegion ?? (locationHint
    ? { ...FALLBACK_REGION, latitude: locationHint.lat, longitude: locationHint.lng }
    : FALLBACK_REGION);
  const routePanelGestureStartHeight = useRef(routePanelHeight);
  const compactPanelStop = compactSelectedEndpoint || isDestinationActive ? null : activeStop ??
    (!isNavigationStarted ? focusedMapStop : null) ??
    orderedStops.find((stop) => !routeStopStatuses[stop.order]) ??
    (isNavigationStarted ? orderedStops[orderedStops.length - 1] : orderedStops[0]) ??
    null;
  const visibleStops = routePanelLevel === 15
    ? compactPanelStop ? [compactPanelStop] : []
    : orderedStops;
  const focusedMapCoordinates = focusedMapTarget?.type === 'origin'
    ? lastResult?.origin?.coordinates ?? null
    : focusedMapTarget?.type === 'destination'
      ? lastResult?.destination?.coordinates ?? null
      : focusedMapStop?.coordinates ?? null;
  const routePanelPanResponder = useMemo(
    () => PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) =>
        Math.abs(gesture.dy) > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderGrant: () => {
        routePanelHeightAnimation.stopAnimation((value) => {
          routePanelGestureStartHeight.current = value;
        });
      },
      onPanResponderMove: (_event, gesture) => {
        const nextHeight = routePanelGestureStartHeight.current - gesture.dy;
        routePanelHeightAnimation.setValue(
          Math.max(availableHeight * 0.15, Math.min(availableHeight * 0.9, nextHeight)),
        );
      },
      onPanResponderRelease: (_event, gesture) => {
        const projectedHeight =
          routePanelGestureStartHeight.current - gesture.dy - gesture.vy * 120;
        const nextLevel = ROUTE_PANEL_LEVELS.reduce((nearest, candidate) =>
          Math.abs(routePanelHeightForLevel(candidate, availableHeight) - projectedHeight) <
            Math.abs(routePanelHeightForLevel(nearest, availableHeight) - projectedHeight)
            ? candidate
            : nearest,
        );
        setRoutePanelLevel(nextLevel);
        if (nextLevel === 15 || nextLevel === 50) {
          stopListRef.current?.scrollTo({ y: 0, animated: true });
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(routePanelHeightAnimation, {
          toValue: routePanelHeight,
          useNativeDriver: false,
          damping: 24,
          stiffness: 220,
        }).start();
      },
    }),
    [routePanelHeight, availableHeight, routePanelHeightAnimation],
  );

  useEffect(() => {
    const animation = Animated.spring(routePanelHeightAnimation, {
      toValue: routePanelHeight,
      useNativeDriver: false,
      damping: 24,
      stiffness: 220,
    });
    animation.start();
    return () => animation.stop();
  }, [routePanelHeight, routePanelHeightAnimation]);

  async function performRouteReverse() {
    if (!lastResult) return;
    setRouteActionsVisible(false);
    try {
      const reversedStops = orderedStops.slice().reverse();
      const reversedIds = reversedStops.map((stop) => stopIdsByOrder[stop.order]);
      const result = await routesApi.optimizeRoute(
        reversedStops.map((stop) => stop.original_address),
        token,
        lastResult.destination?.address,
        lastResult.origin?.address,
        null,
        null,
        reversedIds.every(Boolean) ? reversedIds : undefined,
        true,
      );
      setLastResult(result);
      resetNavigation();
    } catch (error) {
      Alert.alert(
        'Não foi possível inverter a rota',
        error instanceof Error ? error.message : 'Tente novamente em instantes.',
      );
    }
  }

  function confirmRouteReverse() {
    Alert.alert(
      'Inverter rota?',
      'A ordem das paradas e o trajeto serão recalculados. O progresso de visitas será reiniciado.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Inverter rota', onPress: () => void performRouteReverse() },
      ],
    );
  }

  useEffect(() => {
    if (!isHydrated || lastResult) return;
    let cancelled = false;
    setMapInitialCenterReady(false);

    function updateLocationRegion(latitude: number, longitude: number) {
      setCurrentLocationRegion({
        latitude,
        longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      });
      setMapInitialCenterReady(true);
    }

    async function centerOnBestAvailableAddress() {
      if (locationHint) {
        updateLocationRegion(locationHint.lat, locationHint.lng);
        return;
      }

      if (initialReferenceAddress) {
        try {
          const coordinates = await routesApi.geocode(initialReferenceAddress);
          if (cancelled) return;
          const initialCoords = { lat: coordinates.lat, lng: coordinates.lng };
          setInitialLocationHint(initialCoords);
          updateLocationRegion(initialCoords.lat, initialCoords.lng);
          return;
        } catch {
          // Fall back to the device location if the saved address cannot be geocoded.
        }
      }

      if (cancelled) return;
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        setHasLocationPermission(status === 'granted');
        if (status !== 'granted') {
          setMapInitialCenterReady(true);
          return;
        }

        const lastKnown = await Location.getLastKnownPositionAsync({});
        if (lastKnown && !cancelled) {
          updateLocationRegion(lastKnown.coords.latitude, lastKnown.coords.longitude);
        }

        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!cancelled) {
          updateLocationRegion(position.coords.latitude, position.coords.longitude);
        }
      } catch {
        // The map is already visible at FALLBACK_REGION; location is an enhancement.
        if (!cancelled) setMapInitialCenterReady(true);
      }
    }

    void centerOnBestAvailableAddress();
    return () => {
      cancelled = true;
    };
  }, [initialReferenceAddress, isHydrated, lastResult, locationHint]);

  useEffect(() => {
    let cancelled = false;
    Location.getForegroundPermissionsAsync().then(({ granted }) => {
      if (!cancelled) setHasLocationPermission(granted);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!mapReady || !currentLocationRegion || lastResult) return;
    mapRef.current?.animateToRegion(currentLocationRegion, 450);
  }, [mapReady, currentLocationRegion, lastResult]);

  useEffect(() => {
    let cancelled = false;
    const points: Coordinates[] = lastResult
      ? [
          ...(lastResult.origin ? [lastResult.origin.coordinates] : []),
          ...orderedStops.map((stop) => stop.coordinates),
          ...(lastResult.destination ? [lastResult.destination.coordinates] : []),
        ]
      : [];

    setPolyline(null);
    setPolylineError(false);
    if (points.length < 2) {
      setIsPolylineLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setIsPolylineLoading(true);
    routesApi
      .getRoutePolyline(points)
      .then((result) => {
        if (!cancelled) setPolyline(result.path);
      })
      .catch(() => {
        if (!cancelled) setPolylineError(true);
      })
      .finally(() => {
        if (!cancelled) setIsPolylineLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [lastResult, orderedStops]);

  useEffect(() => {
    setRoutePanelLevel(50);
    setFocusedMapTarget(null);
    setCompletionVisible(false);
    setCompletionStatuses({});
    setRouteRating(null);
    setRouteFeedbackComment('');
    setFeedbackSubmitted(false);
    setFeedbackError(null);
  }, [lastResult]);

  useEffect(() => {
    if (!completionVisible) return;
    completionOpacity.setValue(0);
    completionScale.setValue(0.94);
    Animated.parallel([
      Animated.timing(completionOpacity, {
        toValue: 1,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.spring(completionScale, {
        toValue: 1,
        damping: 18,
        stiffness: 180,
        mass: 0.7,
        useNativeDriver: true,
      }),
    ]).start();
  }, [completionVisible, completionOpacity, completionScale]);

  useEffect(() => {
    if (routePanelLevel === 96) return;
    fitCompleteRoute();
  }, [fitCompleteRoute, routePanelLevel]);

  useEffect(() => {
    if (!isNavigationStarted) return;
    if (isDestinationActive && lastResult?.destination) {
      setFocusedMapTarget({ type: 'destination' });
      if (routePanelLevel === 15) setRoutePanelLevel(50);
      return;
    }
    if (activeStopOrder != null) setFocusedMapTarget({ type: 'stop', order: activeStopOrder });
  }, [activeStopOrder, isDestinationActive, isNavigationStarted, lastResult?.destination, routePanelLevel]);

  useEffect(() => {
    if (!focusedMapCoordinates || !mapRef.current || !mapReady || routePanelLevel === 96) return;
    const latitudeDelta = 0.018;
    mapRef.current.animateToRegion(
      {
        latitude: focusedMapCoordinates.lat - latitudeDelta * routePanelHeight / (2 * availableHeight),
        longitude: focusedMapCoordinates.lng,
        latitudeDelta,
        longitudeDelta: 0.018,
      },
      500,
    );
  }, [focusedMapCoordinates, mapReady, routePanelLevel, routePanelHeight, availableHeight]);

  useEffect(() => {
    if (!isNavigationStarted) return;
    const focusOrder = isDestinationActive ? orderedStops.length + 1 : activeStopOrder;
    if (focusOrder == null) return;
    const offset = stopRowOffsets.current[focusOrder];
    if (offset != null) {
      stopListRef.current?.scrollTo({ y: Math.max(0, offset - 12), animated: true });
    }
  }, [activeStopOrder, isDestinationActive, isNavigationStarted, orderedStops.length]);

  function handleEditStop() {
    if (!activeStop) return;
    openStopDetails(activeStop.order);
  }

  function focusMapTarget(target: FocusedMapTarget) {
    setFocusedMapTarget(target);
  }

  function returnToNextPendingStop() {
    if (!nextPendingStop) return;
    selectRouteStop(nextPendingStop.order);
    setFocusedMapTarget({ type: 'stop', order: nextPendingStop.order });
  }

  function openStopDetails(order: number) {
    const id = stopIdsByOrder[order];
    if (!id) {
      Alert.alert('Parada não encontrada', 'Não foi possível abrir os detalhes desta parada.');
      return;
    }
    setFocusedMapTarget(null);
    router.push({ pathname: '/stop-detail', params: { id, source: 'navigation' } });
  }

  function handleSaveAddress() {
    if (!activeStop) return;
    const id = addAddress(activeStop.original_address);
    if (activeLocalStop) {
      updateAddress(id, {
        placeName: activeLocalStop.placeName,
        notes: activeLocalStop.description,
        client: activeLocalStop.client,
        tags: activeLocalStop.tags,
      });
    }
    Alert.alert('Endereço salvo', 'A parada foi adicionada à sua lista de endereços.');
  }

  function handleRemoveAndReoptimize() {
    if (!activeStop) return;
    const id = stopIdsByOrder[activeStop.order];
    if (!id) {
      Alert.alert('Parada não encontrada', 'Não foi possível remover esta ocorrência da rota.');
      return;
    }
    removeStop(id);
    setLastResult(null);
    resetNavigation();
    setDeleteVisible(false);
    router.navigate('/otimizar');
  }

  function handleCancelRoute() {
    setLastResult(null);
    resetNavigation();
  }

  function openRouteCompletion(statuses = routeStopStatuses) {
    setCompletionStatuses(statuses);
    setRouteRating(null);
    setRouteFeedbackComment('');
    setFeedbackSubmitted(false);
    setFeedbackError(null);
    setCompletionVisible(true);
  }

  function closeRouteCompletion() {
    if (isSubmittingFeedback) return;
    setCompletionVisible(false);
    setRouteRating(null);
    setRouteFeedbackComment('');
    setFeedbackSubmitted(false);
    setFeedbackError(null);
    setLastResult(null);
    resetNavigation();
  }

  async function submitRouteFeedback() {
    if (routeRating == null || !lastResult || isSubmittingFeedback) return;
    setIsSubmittingFeedback(true);
    setFeedbackError(null);
    try {
      await feedbackApi.sendRouteFeedback(
        routeRating,
        routeFeedbackComment.trim() || null,
        {
          stop_count: orderedStops.length,
          distance_km: lastResult.total_distance_km,
          duration_min: lastResult.total_duration_min,
          visited_count: completionVisitedCount,
          skipped_count: completionSkippedCount,
        },
        token,
      );
      setFeedbackSubmitted(true);
    } catch {
      setFeedbackError('Não foi possível enviar agora. Verifique sua conexão e tente novamente.');
    } finally {
      setIsSubmittingFeedback(false);
    }
  }

  function updateStopStatus(order: number, status: RouteStopStatus) {
    const nextStatuses = { ...routeStopStatuses, [order]: status };
    markRouteStop(order, status);
    if (
      !lastResult?.destination &&
      orderedStops.length > 0 &&
      orderedStops.every((stop) => !!nextStatuses[stop.order])
    ) {
      openRouteCompletion(nextStatuses);
    }
  }

  async function openNavigationApp(app: 'google_maps' | 'waze' | 'apple_maps') {
    const coordinates = isDestinationActive
      ? lastResult?.destination?.coordinates
      : activeStop?.coordinates;
    if (!coordinates) return;
    const { lat, lng } = coordinates;
    const url =
      app === 'waze'
        ? `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`
        : app === 'apple_maps'
          ? `http://maps.apple.com/?daddr=${lat},${lng}&dirflg=d`
          : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Não foi possível abrir o aplicativo de navegação.');
    }
  }

  function handleNavigate() {
    if (!activeStop && !activeDestination) return;
    if (navigationApp === 'ask_always') {
      setNavigationAppVisible(true);
      return;
    }
    if (navigationApp === 'apple_maps' && Platform.OS === 'android') {
      Alert.alert(
        'Apple Maps indisponível',
        'No Android, escolha Google Maps ou Waze para navegar até esta parada.',
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Google Maps', onPress: () => void openNavigationApp('google_maps') },
          { text: 'Waze', onPress: () => void openNavigationApp('waze') },
        ],
      );
      return;
    }
    void openNavigationApp(navigationApp);
  }

  async function shareRoute() {
    if (!lastResult) return;
    try {
      await Share.share({ message: formatRouteText(lastResult, stops) });
    } catch {
      // O usuário pode fechar o menu de compartilhamento sem enviar.
    }
  }

  async function copyRoute() {
    if (!lastResult) return;
    await Clipboard.setStringAsync(formatRouteText(lastResult, stops));
    Alert.alert('Rota copiada', 'O resumo da rota foi copiado.');
  }

  async function handleExportRoute(format: 'csv' | 'pdf') {
    if (!lastResult) return;
    setIsExportingRoute(true);
    try {
      if (format === 'csv') {
        const directory = FileSystem.cacheDirectory;
        if (!directory) throw new Error('O armazenamento temporário não está disponível.');
        const fileUri = `${directory}rota-otimizada-${Date.now()}.csv`;
        await FileSystem.writeAsStringAsync(fileUri, buildRouteCsv(lastResult, stops, routeStopStatuses));
        if (!(await Sharing.isAvailableAsync())) {
          throw new Error('O compartilhamento de arquivos não está disponível neste aparelho.');
        }
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/csv',
          dialogTitle: 'Exportar rota CSV',
          UTI: 'public.comma-separated-values-text',
        });
      } else {
        const { uri } = await Print.printToFileAsync({
          html: buildRoutePdfHtml(lastResult, stops, routeStopStatuses),
        });
        if (!(await Sharing.isAvailableAsync())) {
          throw new Error('O compartilhamento de arquivos não está disponível neste aparelho.');
        }
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: 'Exportar rota PDF',
          UTI: 'com.adobe.pdf',
        });
      }
    } catch (error) {
      Alert.alert(
        'Não foi possível exportar a rota',
        error instanceof Error ? error.message : 'Tente novamente em instantes.',
      );
    } finally {
      setIsExportingRoute(false);
    }
  }

  async function handleShowCurrentLocation() {
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted) permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Localização desativada', 'Permita o acesso à localização para mostrar sua posição no mapa.');
        return;
      }
      setHasLocationPermission(true);
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const region: Region = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        latitudeDelta: 0.01,
        longitudeDelta: 0.01,
      };
      setCurrentLocationRegion(region);
      mapRef.current?.animateToRegion(region, 450);
    } catch {
      Alert.alert('Localização indisponível', 'Não foi possível obter sua posição atual.');
    }
  }

  const settingsOptions = [
    { label: 'Editar', onPress: handleEditStop },
    {
      label: 'Pular',
      onPress: () => activeStop && updateStopStatus(activeStop.order, 'failed'),
    },
    { label: 'Salvar na lista de endereços', onPress: handleSaveAddress },
    { label: 'Excluir', onPress: () => setDeleteVisible(true) },
  ];

  const deleteOptions = [
    { label: 'Otimizar a rota novamente', onPress: handleRemoveAndReoptimize },
    {
      label: 'Apenas pular a visita',
      onPress: () => activeStop && updateStopStatus(activeStop.order, 'failed'),
    },
  ];

  const navigationOptions = [
    { label: 'Google Maps', onPress: () => void openNavigationApp('google_maps') },
    { label: 'Waze', onPress: () => void openNavigationApp('waze') },
    ...(Platform.OS === 'ios'
      ? [{ label: 'Apple Maps', onPress: () => void openNavigationApp('apple_maps') }]
      : []),
  ];

  const routeActionOptions = [
    {
      label: 'Editar rota',
      onPress: () => router.navigate({ pathname: '/otimizar', params: { editRoute: 'true' } }),
    },
    { label: 'Salvar rota', onPress: openSaveRoute },
    { label: 'Rotas salvas', onPress: () => router.push('/saved-routes') },
    { label: 'Reiniciar rota', onPress: restartNavigation },
    { label: 'Inverter rota', onPress: confirmRouteReverse },
    { label: 'Ajustar ordem', onPress: () => router.push('/reorder-route') },
    { label: 'Cancelar rota', onPress: handleCancelRoute },
    {
      label: isExportingRoute ? 'Preparando exportação…' : 'Exportar rota',
      onPress: () => {
        setRouteActionsVisible(false);
        setExportFormatVisible(true);
      },
      disabled: isExportingRoute,
    },
    { label: 'Compartilhar rota', onPress: () => void shareRoute() },
    { label: 'Copiar rota', onPress: () => void copyRoute() },
    ...(lastResult?.maps_url
      ? [{ label: 'Abrir rota completa no Google Maps', onPress: () => void Linking.openURL(lastResult.maps_url!) }]
      : []),
  ];

  function openSaveRoute() {
    if (!lastResult) return;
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
    setSaveRouteName(`Rota ${new Date().toLocaleDateString('pt-BR')}`);
    setSaveRouteVisible(true);
  }

  async function handleSaveRoute() {
    if (!lastResult || !token || !saveRouteName.trim()) return;
    setIsSavingRoute(true);
    try {
      const stopDetails: SavedRouteStopDetails[] = orderedStops.map((routeStop, index) => {
        const localStopId = stopIdsByOrder[routeStop.order] ?? routeStop.stop_id ?? `saved-${Date.now()}-${index}`;
        const localStop = stops.find((stop) => stop.id === localStopId);
        return {
          id: localStopId,
          address: routeStop.original_address,
          description: localStop?.description ?? '',
          place_name: localStop?.placeName ?? '',
          client: localStop?.client ?? null,
          tags: localStop?.tags ?? [],
        };
      });
      await savedRoutesApi.saveRoute(
        saveRouteName.trim(),
        lastResult,
        {
          addresses: stopDetails.map((stop) => stop.address),
          origin: lastResult.origin?.address ?? origin ?? undefined,
          destination: lastResult.destination?.address ?? destination ?? undefined,
          fixed_first: fixedFirst ?? undefined,
          fixed_last: fixedLast ?? undefined,
          stop_ids: stopDetails.map((stop) => stop.id),
          preserve_order: false,
        },
        stopDetails,
        destinationMode,
        token,
      );
      setSaveRouteVisible(false);
      setRouteActionsVisible(false);
      Alert.alert('Rota salva', 'Você poderá acessá-la em Rotas salvas.');
    } catch (cause) {
      Alert.alert('Não foi possível salvar', cause instanceof Error ? cause.message : 'Tente novamente.');
    } finally {
      setIsSavingRoute(false);
    }
  }

  return (
    <View
      style={styles.container}
      onLayout={(event) => setAvailableHeight(event.nativeEvent.layout.height)}
    >
      {lastResult || mapInitialCenterReady ? (
        <MapView
          ref={mapRef}
          provider={PROVIDER_GOOGLE}
          style={styles.map}
          mapType={mapType}
          showsUserLocation={hasLocationPermission}
          showsMyLocationButton={false}
          initialRegion={initialRegion}
          onMapReady={() => setMapReady(true)}
        >
        {polyline?.length ? (
          <Polyline
            coordinates={polyline.map((point) => ({
              latitude: point.lat,
              longitude: point.lng,
            }))}
            strokeColor={colors.accent}
            strokeWidth={5}
            zIndex={1}
          />
        ) : null}

        {lastResult?.origin ? (
          <Marker
            coordinate={{
              latitude: lastResult.origin.coordinates.lat,
              longitude: lastResult.origin.coordinates.lng,
            }}
            zIndex={focusedMapTarget?.type === 'origin' ? 10 : 1}
            onPress={() => focusMapTarget({ type: 'origin' })}
          >
            <View
              style={[
                styles.pinBadge,
                styles.pinBadgeFixed,
                focusedMapTarget?.type === 'origin' && styles.pinBadgeActive,
              ]}
            >
              <Ionicons name="home" size={14} color={colors.onAccent} />
            </View>
          </Marker>
        ) : null}

        {orderedStops.map((stop) => {
          const status = routeStopStatuses[stop.order];
          const isActive = isNavigationStarted && activeStopOrder === stop.order;
          const isFocused = focusedMapTarget?.type === 'stop' && focusedMapTarget.order === stop.order;
          return (
            <Marker
              key={`${stop.order}-${status ?? 'pending'}-${isActive ? 'active' : isFocused ? 'focused' : 'idle'}`}
              coordinate={{ latitude: stop.coordinates.lat, longitude: stop.coordinates.lng }}
              zIndex={isActive ? 10 : 1}
              onPress={() => {
                if (isNavigationStarted) {
                  selectRouteStop(stop.order);
                  if (routePanelLevel === 15) setRoutePanelLevel(50);
                } else {
                  focusMapTarget({ type: 'stop', order: stop.order });
                }
              }}
            >
              <View
                style={[
                  styles.pinBadge,
                  (isActive || isFocused) && styles.pinBadgeActive,
                  status === 'visited' && styles.pinBadgeVisited,
                  status === 'failed' && styles.pinBadgeFailed,
                ]}
              >
                <Text style={styles.pinBadgeText}>{stop.order}</Text>
              </View>
            </Marker>
          );
        })}

        {lastResult?.destination ? (
          <Marker
            coordinate={{
              latitude: lastResult.destination.coordinates.lat,
              longitude: lastResult.destination.coordinates.lng,
            }}
            zIndex={activeDestination || focusedMapTarget?.type === 'destination' ? 10 : 1}
            onPress={() => {
              if (isNavigationStarted) {
                selectRouteDestination();
                if (routePanelLevel === 15) setRoutePanelLevel(50);
              } else {
                focusMapTarget({ type: 'destination' });
              }
            }}
          >
            <View
              style={[
                styles.pinBadge,
                styles.pinBadgeFixed,
                (activeDestination || focusedMapTarget?.type === 'destination') && styles.pinBadgeActive,
              ]}
            >
              <Ionicons name="flag" size={14} color={colors.onAccent} />
            </View>
          </Marker>
        ) : null}
        </MapView>
      ) : (
        <View style={styles.mapCentering}>
          <ActivityIndicator color={colors.accent} />
        </View>
      )}

      <Pressable
        style={[styles.searchBar, { top: insets.top + 10 }]}
        onPress={() => router.navigate({ pathname: '/otimizar', params: { editRoute: 'true' } })}
      >
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <Text style={styles.searchPlaceholder}>
          {lastResult ? 'Editar rota' : 'Para onde vamos?'}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Camadas do mapa"
        style={[styles.mapLayersButton, { top: insets.top + 68 }]}
        onPress={() => setMapTypeVisible(true)}
      >
        <Ionicons name="layers-outline" size={20} color={colors.text} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Mostrar minha localização"
        style={[styles.currentLocationButton, { top: insets.top + 126 }]}
        onPress={() => void handleShowCurrentLocation()}
      >
        <Ionicons name={hasLocationPermission ? 'locate' : 'locate-outline'} size={20} color={colors.text} />
      </Pressable>
      {lastResult ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Mostrar trajeto completo"
          style={[styles.currentLocationButton, { top: insets.top + 184 }]}
          onPress={focusCompleteRoute}
        >
          <Ionicons name="scan-outline" size={20} color={colors.text} />
        </Pressable>
      ) : null}
      <Pressable
        accessibilityLabel="Rotas salvas"
        style={[styles.savedRoutesButton, { top: insets.top + 10 }]}
        onPress={() => router.push('/saved-routes')}
      >
        <Ionicons name="bookmark-outline" size={20} color={colors.text} />
      </Pressable>

      {focusedMapStop && !isNavigationStarted && routePanelLevel !== 96 ? (
        <View style={[styles.mapStopPreview, { bottom: routePanelHeight + 12 }]}>
          <View style={styles.mapStopPreviewCopy}>
            <Text style={styles.mapStopPreviewTitle} numberOfLines={1}>
              {focusedMapLocalStop?.placeName || focusedMapStop.original_address}
            </Text>
            {focusedMapLocalStop?.placeName ? (
              <Text style={styles.mapStopPreviewAddress} numberOfLines={1}>
                {focusedMapStop.original_address}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir detalhes da parada selecionada"
            style={styles.mapStopPreviewAction}
            onPress={() => openStopDetails(focusedMapStop.order)}
          >
            <Ionicons name="create-outline" size={18} color={colors.onAccent} />
            <Text style={styles.mapStopPreviewActionText}>Detalhes</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fechar cartão da parada selecionada"
            style={styles.mapStopPreviewClose}
            onPress={() => setFocusedMapTarget(null)}
          >
            <Ionicons name="close" size={18} color={colors.text} />
          </Pressable>
        </View>
      ) : null}

      {lastResult ? (
        <Animated.View
          style={[
            styles.routePanel,
            {
              height: routePanelHeightAnimation,
              maxHeight: availableHeight,
              paddingBottom: routePanelLevel === 15 ? 3 : 12,
            },
            routePanelLevel === 15 && styles.routePanelCompact,
          ]}
        >
          <View
            accessible
            accessibilityLabel="Arraste para expandir ou recolher o painel da rota"
            accessibilityHint={`Arraste para mudar o painel de ${routePanelLevel}%`}
            {...routePanelPanResponder.panHandlers}
            style={[
              styles.dragHandlePressable,
              routePanelLevel === 15 && styles.dragHandlePressableCompact,
            ]}
          >
            <View style={styles.dragHandle} />
          </View>
          {routePanelLevel === 50 || routePanelLevel === 96 ? (
            <View style={styles.routeHeader}>
              <View style={styles.routeHeaderText}>
                <Text style={styles.routeTitle}>Rota otimizada</Text>
                <Text style={styles.routeSummary}>
                  {orderedStops.length === 0
                    ? 'Trajeto direto'
                    : `${orderedStops.length} ${orderedStops.length === 1 ? 'parada' : 'paradas'}`}
                  {' · '}{lastResult.total_distance_km.toFixed(1)} km
                  {lastResult.total_duration_min != null
                    ? ` · ${Math.round(lastResult.total_duration_min)} min`
                    : ''}
                </Text>
              </View>
              {isPolylineLoading ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : null}
              <Pressable
                accessibilityLabel="Mais opções da rota"
                style={styles.headerAction}
                onPress={() => setRouteActionsVisible(true)}
              >
                <Ionicons name="ellipsis-vertical" size={20} color={colors.textMuted} />
              </Pressable>
            </View>
          ) : null}

          {polylineError && routePanelLevel === 50 ? (
            <Text style={styles.polylineError}>Traçado indisponível; exibindo os pontos da rota.</Text>
          ) : null}

          {!isNavigationStarted && routePanelLevel === 50 ? (
            <Pressable style={styles.startButton} onPress={startNavigation}>
              <Text style={styles.startButtonText}>Iniciar Rota</Text>
            </Pressable>
          ) : null}

          <ScrollView
            ref={stopListRef}
            style={[
              styles.stopList,
              routePanelLevel === 15
                ? styles.stopListCompact
                : routePanelLevel === 96
                  ? styles.stopListExpanded
                  : styles.stopListDefault,
            ]}
            contentContainerStyle={styles.stopListContent}
            showsVerticalScrollIndicator
          >
            {lastResult.origin && (routePanelLevel !== 15 || compactSelectedEndpoint === 'origin') ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Centralizar ponto de partida no mapa"
                style={[styles.endpointRow, focusedMapTarget?.type === 'origin' && styles.endpointRowFocused]}
                onPress={() => focusMapTarget({ type: 'origin' })}
              >
                <Ionicons name="home" size={18} color={colors.accent} />
                <View style={styles.stopCopy}>
                  <Text style={styles.stopAddress}>{lastResult.origin.address}</Text>
                  <Text style={styles.stopCaption}>Ponto de partida</Text>
                </View>
                <Ionicons name="locate-outline" size={17} color={colors.textMuted} />
              </Pressable>
            ) : null}

            {visibleStops.map((stop) => {
              const localStop = stops.find((item) => item.id === stopIdsByOrder[stop.order]);
              const status = routeStopStatuses[stop.order];
              const isActive = isNavigationStarted && activeStopOrder === stop.order;
              const isPast = isNavigationStarted && !!status && !isActive;
              const distanceToDisplay = distanceDisplayedOnStop(lastResult, orderedStops, stop.order);
              const durationToDisplay = durationDisplayedOnStop(lastResult, orderedStops, stop.order);
              return (
                <View
                  key={stop.order}
                  style={[
                    routePanelLevel === 15 && styles.compactStopCard,
                    isActive && routePanelLevel !== 15 && styles.activeStopGroup,
                  ]}
                  onLayout={(event) => {
                    stopRowOffsets.current[stop.order] = event.nativeEvent.layout.y;
                  }}
                >
                  <View
                    style={[
                      styles.stopRow,
                      routePanelLevel === 15 && styles.stopRowCompact,
                      isActive && routePanelLevel !== 15 && styles.stopRowActive,
                      status === 'failed' && styles.stopRowFailed,
                    ]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Centralizar parada ${stop.order} no mapa`}
                      style={styles.stopRowMain}
                      onPress={() => {
                        if (isNavigationStarted) {
                          selectRouteStop(stop.order);
                          if (routePanelLevel === 15) setRoutePanelLevel(50);
                        } else {
                          focusMapTarget({ type: 'stop', order: stop.order });
                        }
                      }}
                    >
                      <View
                        style={[
                          styles.orderBadge,
                          isActive && routePanelLevel !== 15 && styles.orderBadgeActive,
                          status === 'visited' && styles.orderBadgeVisited,
                          status === 'failed' && styles.orderBadgeFailed,
                        ]}
                      >
                        <Text style={styles.orderText}>{stop.order}</Text>
                      </View>
                      <View style={styles.stopCopy}>
                        <Text
                          style={[
                            styles.stopAddress,
                            routePanelLevel === 15 && styles.stopAddressCompact,
                            isActive && routePanelLevel !== 15 && styles.stopAddressActive,
                            isPast && styles.stopAddressPast,
                            status === 'failed' && styles.stopAddressFailed,
                          ]}
                        >
                          {localStop?.placeName || stop.original_address}
                        </Text>
                        {localStop?.placeName && routePanelLevel !== 15 ? (
                          <Text style={styles.stopCaption}>{stop.original_address}</Text>
                        ) : null}
                        {routePanelLevel !== 15 && status === 'failed' ? (
                          <Text style={styles.failedLabel}>Falhada</Text>
                        ) : routePanelLevel !== 15 && status === 'visited' ? (
                          <Text style={styles.visitedLabel}>Visitada</Text>
                        ) : null}
                      </View>
                      {(distanceToDisplay != null || durationToDisplay != null) && routePanelLevel !== 15 ? (
                        <View style={styles.legMetrics}>
                          {distanceToDisplay != null ? (
                            <Text numberOfLines={1} style={styles.legDistance}>
                              {distanceToDisplay.toFixed(1)} km
                            </Text>
                          ) : null}
                          {durationToDisplay != null ? (
                            <Text numberOfLines={1} style={styles.legTime}>
                              {formatRouteDuration(durationToDisplay)}
                            </Text>
                          ) : null}
                        </View>
                      ) : null}
                    </Pressable>
                    {!isNavigationStarted ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Abrir detalhes da parada ${stop.order}`}
                        style={styles.stopDetailsButton}
                        onPress={() => openStopDetails(stop.order)}
                      >
                        <Ionicons name="create-outline" size={19} color={colors.textMuted} />
                      </Pressable>
                    ) : routePanelLevel !== 15 ? (
                      <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                    ) : null}
                  </View>
                  {isActive ? (
                    <View
                      style={[
                        styles.activeActions,
                        routePanelLevel === 15 && styles.activeActionsCompact,
                      ]}
                    >
                      <Pressable
                        accessibilityLabel="Opções da parada"
                        style={[
                          styles.settingsButton,
                          routePanelLevel === 15 && styles.settingsButtonCompact,
                        ]}
                        onPress={() => setSettingsVisible(true)}
                      >
                        <Ionicons name="settings-outline" size={23} color={colors.text} />
                      </Pressable>
                      <Pressable
                        style={[
                          styles.navigateButton,
                          routePanelLevel === 15 && styles.actionButtonCompact,
                        ]}
                        onPress={handleNavigate}
                      >
                        <Ionicons name="navigate" size={18} color={colors.onAccent} />
                        <Text
                          style={[
                            styles.navigateButtonText,
                            routePanelLevel === 15 && styles.actionButtonTextCompact,
                          ]}
                          numberOfLines={1}
                        >
                          Navegar
                        </Text>
                      </Pressable>
                      <Pressable
                        style={[
                          styles.visitedButton,
                          routePanelLevel === 15 && styles.actionButtonCompact,
                        ]}
                        onPress={() => updateStopStatus(stop.order, 'visited')}
                      >
                        <Ionicons name="checkmark" size={18} color={colors.success} />
                        <Text
                          style={[
                            styles.visitedButtonText,
                            routePanelLevel === 15 && styles.actionButtonTextCompact,
                          ]}
                          numberOfLines={1}
                        >
                          {stop.order === orderedStops[orderedStops.length - 1]?.order && !lastResult.destination
                            ? 'Concluir'
                            : 'Visitado'}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })}

            {lastResult.destination &&
            (routePanelLevel !== 15 || activeDestination || compactSelectedEndpoint === 'destination') ? (
              <View style={[
                activeDestination && styles.activeStopGroup,
                routePanelLevel === 15 && styles.compactDestinationCard,
              ]}
                onLayout={(event) => {
                  stopRowOffsets.current[orderedStops.length + 1] = event.nativeEvent.layout.y;
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Centralizar destino final no mapa"
                  style={[
                    styles.endpointRow,
                    (activeDestination || focusedMapTarget?.type === 'destination') && styles.endpointRowFocused,
                  ]}
                  onPress={() => {
                    if (isNavigationStarted) {
                      selectRouteDestination();
                      if (routePanelLevel === 15) setRoutePanelLevel(50);
                    } else {
                      focusMapTarget({ type: 'destination' });
                    }
                  }}
                >
                  <Ionicons name="flag" size={18} color={activeDestination ? colors.accent : colors.textMuted} />
                  <View style={styles.stopCopy}>
                    <Text style={[styles.stopAddress, activeDestination && styles.stopAddressActive]}>
                      {lastResult.destination.address}
                    </Text>
                    <Text style={styles.stopCaption}>Destino final</Text>
                    {distanceToDestinationDisplayed(lastResult, orderedStops) != null ||
                    durationToDestinationDisplayed(lastResult, orderedStops) != null ? (
                      <View style={styles.endpointMetrics}>
                        {distanceToDestinationDisplayed(lastResult, orderedStops) != null ? (
                          <Text style={styles.legDistance}>
                            {distanceToDestinationDisplayed(lastResult, orderedStops)!.toFixed(1)} km
                          </Text>
                        ) : null}
                        {durationToDestinationDisplayed(lastResult, orderedStops) != null ? (
                          <Text style={styles.legTime}>
                            {formatRouteDuration(durationToDestinationDisplayed(lastResult, orderedStops)!)}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                  <Ionicons name="locate-outline" size={17} color={colors.textMuted} />
                </Pressable>
                {activeDestination ? (
                  <View style={styles.endpointActions}>
                    <Pressable style={styles.navigateButton} onPress={handleNavigate}>
                      <Ionicons name="navigate" size={18} color={colors.onAccent} />
                      <Text style={styles.navigateButtonText} numberOfLines={1}>Navegar</Text>
                    </Pressable>
                    {allStopsResolved ? (
                      <Pressable style={styles.visitedButton} onPress={() => openRouteCompletion()}>
                        <Ionicons name="checkmark" size={18} color={colors.success} />
                        <Text style={styles.visitedButtonText} numberOfLines={1}>Concluir rota</Text>
                      </Pressable>
                    ) : (
                      <Pressable style={styles.endpointReturnButton} onPress={returnToNextPendingStop}>
                        <Ionicons name="arrow-back" size={17} color={colors.text} />
                        <Text style={styles.endpointReturnButtonText} numberOfLines={1}>
                          Voltar às paradas
                        </Text>
                      </Pressable>
                    )}
                  </View>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          {isNavigationStarted && !activeStop && !activeDestination && routePanelLevel === 50 ? (
            <Pressable style={styles.finishedButton} onPress={() => openRouteCompletion()}>
              <Text style={styles.visitedButtonText} numberOfLines={1}>Rota concluída · Finalizar</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      ) : null}

      <Modal
        visible={completionVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={closeRouteCompletion}
      >
        <KeyboardAvoidingView
          style={styles.completionKeyboard}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View
            style={[
              styles.completionBackdrop,
              { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 },
            ]}
          >
            <Animated.View
              style={[
                styles.completionCard,
                {
                  maxHeight: windowHeight - insets.top - insets.bottom - 24,
                  opacity: completionOpacity,
                  transform: [{ scale: completionScale }],
                },
              ]}
            >
              <ScrollView
                style={styles.completionScroll}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.completionCardContent}
              >
                <View style={styles.completionIconHalo}>
                  <View style={styles.completionIconCircle}>
                    <Ionicons name="checkmark" size={34} color={colors.onAccent} />
                  </View>
                </View>
                <Text style={styles.completionEyebrow}>TRAJETO FINALIZADO</Text>
                <Text style={styles.completionTitle}>
                  {feedbackSubmitted ? 'Obrigado pelo feedback!' : 'Rota concluída!'}
                </Text>
                <Text style={styles.completionMessage}>
                  {feedbackSubmitted
                    ? 'Agradecemos por compartilhar sua experiência.'
                    : 'Você chegou ao fim da rota. Bom trabalho!'}
                </Text>

                <View style={styles.completionStats}>
                  <View style={styles.completionStat}>
                    <Ionicons name="location-outline" size={18} color={colors.accent} />
                    <Text style={styles.completionStatValue}>{orderedStops.length}</Text>
                    <Text style={styles.completionStatLabel}>
                      {orderedStops.length === 1 ? 'parada' : 'paradas'}
                    </Text>
                  </View>
                  <View style={styles.completionStatDivider} />
                  <View style={styles.completionStat}>
                    <Ionicons name="navigate-outline" size={18} color={colors.accent} />
                    <Text style={styles.completionStatValue}>
                      {lastResult ? lastResult.total_distance_km.toFixed(1) : '—'}
                    </Text>
                    <Text style={styles.completionStatLabel}>km</Text>
                  </View>
                  <View style={styles.completionStatDivider} />
                  <View style={styles.completionStat}>
                    <Ionicons name="time-outline" size={18} color={colors.accent} />
                    <Text style={styles.completionStatValue}>
                      {lastResult?.total_duration_min != null
                        ? formatRouteDuration(lastResult.total_duration_min)
                        : '—'}
                    </Text>
                    <Text style={styles.completionStatLabel}>tempo</Text>
                  </View>
                </View>

                <Text style={styles.completionStatusSummary}>
                  {completionVisitedCount} {completionVisitedCount === 1 ? 'visitada' : 'visitadas'}
                  {' · '}{completionSkippedCount} {completionSkippedCount === 1 ? 'pulada' : 'puladas'}
                </Text>

                {feedbackSubmitted ? (
                  <View style={styles.feedbackThanks}>
                    <Ionicons name="heart" size={17} color={colors.success} />
                    <Text style={styles.feedbackThanksText}>Sua opinião faz diferença.</Text>
                  </View>
                ) : (
                  <View style={styles.feedbackSection}>
                    <View style={styles.feedbackDivider} />
                    <Text style={styles.feedbackTitle}>Como foi sua experiência?</Text>
                    <Text style={styles.feedbackDescription}>Sua avaliação é opcional.</Text>
                    <View style={styles.ratingChoices}>
                      {[1, 2, 3, 4, 5].map((rating) => (
                        <Pressable
                          key={rating}
                          accessibilityRole="button"
                          accessibilityLabel={`Avaliar rota com ${rating} ${rating === 1 ? 'estrela' : 'estrelas'}`}
                          accessibilityState={{ selected: routeRating === rating }}
                          hitSlop={5}
                          style={styles.ratingButton}
                          onPress={() => setRouteRating(rating)}
                        >
                          <Ionicons
                            name={routeRating != null && rating <= routeRating ? 'star' : 'star-outline'}
                            size={30}
                            color={routeRating != null && rating <= routeRating ? '#f5b942' : colors.textMuted}
                          />
                        </Pressable>
                      ))}
                    </View>
                    <TextInput
                      accessibilityLabel="Comentário sobre a rota, opcional"
                      style={styles.feedbackInput}
                      placeholder="Quer comentar? (opcional)"
                      placeholderTextColor={colors.textMuted}
                      value={routeFeedbackComment}
                      onChangeText={setRouteFeedbackComment}
                      maxLength={500}
                      multiline
                      numberOfLines={3}
                      textAlignVertical="top"
                    />
                    <Text style={styles.feedbackCharacterCount}>
                      {routeFeedbackComment.length}/500
                    </Text>
                    {feedbackError ? (
                      <Text accessibilityRole="alert" style={styles.feedbackError}>
                        {feedbackError}
                      </Text>
                    ) : null}
                    <Pressable
                      style={[
                        styles.completionButton,
                        (routeRating == null || isSubmittingFeedback) && styles.completionButtonDisabled,
                      ]}
                      disabled={routeRating == null || isSubmittingFeedback}
                      onPress={submitRouteFeedback}
                    >
                      {isSubmittingFeedback ? (
                        <ActivityIndicator color={colors.onAccent} />
                      ) : (
                        <>
                          <Text style={styles.completionButtonText}>Enviar avaliação</Text>
                          <Ionicons name="arrow-forward" size={18} color={colors.onAccent} />
                        </>
                      )}
                    </Pressable>
                    <Pressable
                      style={styles.feedbackSkipButton}
                      disabled={isSubmittingFeedback}
                      onPress={closeRouteCompletion}
                    >
                      <Text style={styles.feedbackSkipText}>Agora não</Text>
                    </Pressable>
                  </View>
                )}

                {feedbackSubmitted ? (
                  <Pressable style={styles.completionButton} onPress={closeRouteCompletion}>
                    <Text style={styles.completionButtonText}>Voltar ao mapa</Text>
                    <Ionicons name="arrow-forward" size={18} color={colors.onAccent} />
                  </Pressable>
                ) : null}
              </ScrollView>
            </Animated.View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <OptionSheet
        visible={settingsVisible}
        onClose={() => setSettingsVisible(false)}
        title="Parada atual"
        options={settingsOptions}
      />
      <Modal
        visible={saveRouteVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setSaveRouteVisible(false)}
      >
        <Pressable style={styles.saveRouteBackdrop} onPress={() => setSaveRouteVisible(false)}>
          <Pressable style={styles.saveRouteCard} onPress={() => {}}>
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
              onSubmitEditing={() => void handleSaveRoute()}
            />
            <Pressable
              style={[styles.saveRouteButton, (!saveRouteName.trim() || isSavingRoute) && styles.saveRouteButtonDisabled]}
              disabled={!saveRouteName.trim() || isSavingRoute}
              onPress={() => void handleSaveRoute()}
            >
              {isSavingRoute ? (
                <ActivityIndicator color={colors.onAccent} />
              ) : (
                <Text style={styles.saveRouteButtonText}>Salvar</Text>
              )}
            </Pressable>
            <Pressable style={styles.saveRouteCancel} onPress={() => setSaveRouteVisible(false)}>
              <Text style={styles.saveRouteCancelText}>Cancelar</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <OptionSheet
        visible={deleteVisible}
        onClose={() => setDeleteVisible(false)}
        title="Ao excluir, você deseja..."
        options={deleteOptions}
      />
      <OptionSheet
        visible={navigationAppVisible}
        onClose={() => setNavigationAppVisible(false)}
        title="Escolha o aplicativo para navegar"
        options={navigationOptions}
      />
      <OptionSheet
        visible={routeActionsVisible}
        onClose={() => setRouteActionsVisible(false)}
        title="Opções da rota"
        options={routeActionOptions}
      />
      <OptionSheet
        visible={exportFormatVisible}
        onClose={() => setExportFormatVisible(false)}
        title="Escolha o formato da exportação"
        options={[
          { label: 'PDF', onPress: () => void handleExportRoute('pdf') },
          { label: 'CSV', onPress: () => void handleExportRoute('csv') },
        ]}
      />
      <OptionSheet
        visible={mapTypeVisible}
        onClose={() => setMapTypeVisible(false)}
        title="Camada do mapa"
        options={[
          { label: 'Padrão', onPress: () => setMapType('standard') },
          { label: 'Satélite', onPress: () => setMapType('satellite') },
          { label: 'Híbrido', onPress: () => setMapType('hybrid') },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  map: StyleSheet.absoluteFill,
  mapCentering: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  pinBadge: {
    minWidth: 38,
    height: 38,
    paddingHorizontal: 2,
    borderRadius: 19,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.onAccent,
  },
  pinBadgeActive: { borderWidth: 4 },
  pinBadgeFixed: { backgroundColor: colors.textMuted },
  pinBadgeVisited: { backgroundColor: colors.success },
  pinBadgeFailed: { backgroundColor: colors.dangerMuted },
  pinBadgeText: {
    color: colors.onAccent,
    fontWeight: '700',
    fontSize: 12,
    lineHeight: 15,
    includeFontPadding: false,
    flexShrink: 0,
    minWidth: 24,
    textAlign: 'center',
  },
  searchBar: {
    position: 'absolute',
    left: 16,
    right: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  searchPlaceholder: {
    flex: 1,
    minWidth: 0,
    color: colors.textMuted,
    fontSize: 15,
  },
  savedRoutesButton: {
    position: 'absolute',
    right: 16,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  mapStopPreview: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 7,
  },
  mapStopPreviewCopy: { flex: 1, minWidth: 0, gap: 2 },
  mapStopPreviewTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  mapStopPreviewAddress: { color: colors.textMuted, fontSize: 11 },
  mapStopPreviewAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: colors.accent,
  },
  mapStopPreviewActionText: { color: colors.onAccent, fontSize: 12, fontWeight: '700' },
  mapStopPreviewClose: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: colors.background,
  },
  mapLayersButton: {
    position: 'absolute',
    right: 16,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    elevation: 4,
  },
  currentLocationButton: {
    position: 'absolute',
    right: 16,
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    elevation: 4,
  },
  completionBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(4, 8, 18, 0.78)',
    paddingHorizontal: 22,
  },
  completionKeyboard: { flex: 1 },
  completionCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 26,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  completionScroll: { width: '100%', flexShrink: 1 },
  completionCardContent: { alignItems: 'center', padding: 24 },
  completionIconHalo: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 44,
    backgroundColor: 'rgba(26, 127, 60, 0.18)',
    marginBottom: 18,
  },
  completionIconCircle: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 32,
    backgroundColor: colors.success,
  },
  completionEyebrow: {
    color: colors.success,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.6,
    marginBottom: 7,
  },
  completionTitle: { color: colors.text, fontSize: 25, fontWeight: '800', textAlign: 'center' },
  completionMessage: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 22,
  },
  completionStats: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  completionStat: { flex: 1, alignItems: 'center', gap: 3, paddingHorizontal: 3 },
  completionStatDivider: { width: 1, height: 42, backgroundColor: colors.border },
  completionStatValue: { color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  completionStatLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  completionStatusSummary: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 15,
    marginBottom: 22,
  },
  completionButton: {
    width: '100%',
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    borderRadius: 12,
    backgroundColor: colors.accent,
  },
  completionButtonText: { color: colors.onAccent, fontSize: 15, fontWeight: '700' },
  completionButtonDisabled: { opacity: 0.42 },
  feedbackSection: { width: '100%', alignItems: 'center' },
  feedbackDivider: { width: '100%', height: 1, backgroundColor: colors.border, marginBottom: 18 },
  feedbackTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
  feedbackDescription: { color: colors.textMuted, fontSize: 13, marginTop: 5 },
  ratingChoices: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginTop: 13,
    marginBottom: 12,
  },
  ratingButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  feedbackInput: {
    width: '100%',
    minHeight: 82,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.background,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    paddingHorizontal: 13,
    paddingVertical: 11,
  },
  feedbackCharacterCount: {
    alignSelf: 'flex-end',
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 5,
    marginBottom: 10,
  },
  feedbackError: {
    alignSelf: 'stretch',
    color: colors.dangerMuted,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 10,
  },
  feedbackSkipButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  feedbackSkipText: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  feedbackThanks: {
    width: '100%',
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(26, 127, 60, 0.12)',
    marginBottom: 18,
  },
  feedbackThanksText: { color: colors.success, fontSize: 14, fontWeight: '700' },
  saveRouteBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 24,
  },
  saveRouteCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 20,
    gap: 12,
  },
  saveRouteTitle: { color: colors.text, fontSize: 20, fontWeight: '700' },
  saveRouteDescription: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  saveRouteInput: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    color: colors.text,
    borderRadius: 10,
    padding: 12,
    fontSize: 16,
  },
  saveRouteButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: 10,
  },
  saveRouteButtonDisabled: { opacity: 0.5 },
  saveRouteButtonText: { color: colors.onAccent, fontSize: 16, fontWeight: '700' },
  saveRouteCancel: { alignItems: 'center', padding: 10 },
  saveRouteCancelText: { color: colors.textMuted, fontWeight: '600' },
  routePanel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 10,
  },
  routePanelCompact: {
    backgroundColor: colors.background,
    borderTopWidth: 0,
    paddingTop: 4,
    paddingHorizontal: 20,
    shadowOpacity: 0,
    elevation: 0,
  },
  dragHandle: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.textMuted,
    opacity: 0.55,
  },
  dragHandlePressable: {
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dragHandlePressableCompact: { height: 20 },
  routeHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  routeHeaderText: { flex: 1, gap: 4 },
  headerAction: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  routeTitle: { color: colors.text, fontSize: 19, fontWeight: '700' },
  routeSummary: { color: colors.textMuted, fontSize: 14 },
  polylineError: { color: colors.dangerMuted, fontSize: 12, marginBottom: 8 },
  startButton: {
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    minHeight: 48,
    marginBottom: 10,
  },
  startButtonText: { color: colors.onAccent, fontWeight: '700', fontSize: 16, width: '100%', textAlign: 'center' },
  stopList: { flex: 1, flexShrink: 1 },
  stopListCompact: { flex: 0, flexShrink: 0, maxHeight: 84 },
  stopListDefault: { maxHeight: '78%' },
  stopListExpanded: { maxHeight: '92%' },
  stopListContent: { paddingBottom: 4 },
  endpointRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  endpointRowFocused: { backgroundColor: 'rgba(29, 78, 216, 0.18)' },
  compactDestinationCard: { borderRadius: 10, paddingHorizontal: 8 },
  endpointActions: { flexDirection: 'row', gap: 9, paddingHorizontal: 8, paddingBottom: 8 },
  endpointReturnButton: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.background,
  },
  endpointReturnButtonText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  stopRow: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  stopRowCompact: {
    minHeight: 42,
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderBottomWidth: 0,
  },
  stopRowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stopDetailsButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    backgroundColor: colors.background,
  },
  stopRowActive: {
    backgroundColor: 'rgba(29, 78, 216, 0.18)',
    borderBottomColor: 'transparent',
  },
  activeStopGroup: {
    backgroundColor: 'rgba(29, 78, 216, 0.18)',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  compactStopCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 4,
    marginBottom: 2,
  },
  stopRowFailed: { backgroundColor: 'rgba(180, 83, 97, 0.08)' },
  orderBadge: {
    minWidth: 36,
    height: 36,
    paddingHorizontal: 4,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  orderBadgeActive: { minWidth: 40, height: 40, borderRadius: 20 },
  orderBadgeVisited: { backgroundColor: colors.success },
  orderBadgeFailed: { backgroundColor: colors.dangerMuted },
  orderText: {
    color: colors.onAccent,
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '700',
    includeFontPadding: false,
    minWidth: 24,
    textAlign: 'center',
  },
  stopCopy: { flex: 1, gap: 3 },
  stopAddress: { color: colors.text, fontSize: 14, fontWeight: '600' },
  stopAddressCompact: { fontSize: 13 },
  stopAddressActive: { color: '#fff', fontSize: 15 },
  stopAddressPast: { color: colors.textMuted },
  stopAddressFailed: { color: colors.dangerMuted, textDecorationLine: 'line-through' },
  stopCaption: { color: colors.textMuted, fontSize: 12 },
  failedLabel: { color: colors.dangerMuted, fontSize: 11, fontWeight: '700' },
  visitedLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  legMetrics: { alignItems: 'flex-end', width: 84, minWidth: 84, flexShrink: 0 },
  legDistance: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    includeFontPadding: false,
    flexShrink: 0,
    width: '100%',
    paddingRight: 8,
    textAlign: 'right',
  },
  legTime: {
    color: colors.textMuted,
    fontSize: 11,
    textAlign: 'right',
    includeFontPadding: false,
    width: '100%',
    paddingRight: 8,
  },
  endpointMetrics: { gap: 2, marginTop: 2 },
  activeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 8,
    paddingTop: 0,
    paddingBottom: 12,
  },
  activeActionsCompact: {
    gap: 6,
    paddingHorizontal: 4,
    paddingBottom: 0,
  },
  settingsButton: {
    width: 48,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    borderRadius: 10,
  },
  settingsButtonCompact: { width: 36, height: 34 },
  navigateButton: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.accent,
    borderRadius: 10,
  },
  actionButtonCompact: { height: 34 },
  actionButtonTextCompact: { fontSize: 12 },
  navigateButtonText: {
    color: colors.onAccent,
    fontSize: 15,
    fontWeight: '700',
    
    includeFontPadding: false,
    paddingRight: 4,
  },
  visitedButton: {
    flex: 1,
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.success,
    borderRadius: 10,
  },
  visitedButtonText: {
    color: colors.success,
    fontSize: 14,
    fontWeight: '700',
    includeFontPadding: false,
    paddingRight: 4,
  },
  finishedButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.success,
    borderRadius: 10,
    marginTop: 10,
  },
});
