import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import type { Client } from '../addressBook/AddressBookContext';
import type { Coordinates, RouteResponse } from '../api/types';

const STORAGE_KEY = 'stops';

export type DestinationMode = 'return_to_origin' | 'custom' | 'none';
export type RouteStopStatus = 'visited' | 'failed';

export interface Stop {
  id: string;
  address: string;
  description: string;
  placeName: string;
  client: Client | null;
  tags: string[];
}

interface PersistedState {
  stops: Stop[];
  origin: string;
  destination: string;
  destinationMode: DestinationMode;
  fixedFirst: string | null;
  fixedLast: string | null;
}

interface StopsContextValue {
  stops: Stop[];
  isHydrated: boolean;
  addStop: (address: string) => void;
  addStops: (items: { address: string; description: string }[], mode: 'add' | 'replace') => void;
  removeStop: (id: string) => void;
  updateStopDescription: (id: string, description: string) => void;
  updateStop: (id: string, patch: Partial<Omit<Stop, 'id'>>) => void;
  clearStops: () => void;
  clearAll: () => void;
  origin: string;
  setOrigin: (value: string) => void;
  destination: string;
  setDestination: (value: string) => void;
  destinationMode: DestinationMode;
  setDestinationMode: (mode: DestinationMode) => void;
  loadSavedRoute: (route: {
    stops: Stop[];
    origin: string;
    destination: string;
    destinationMode: DestinationMode;
    fixedFirst: string | null;
    fixedLast: string | null;
    result: RouteResponse;
  }) => void;
  fixedFirst: string | null;
  toggleFixedFirst: (address: string) => void;
  fixedLast: string | null;
  toggleFixedLast: (address: string) => void;
  locationHint: Coordinates | null;
  setLocationHint: (coords: Coordinates) => void;
  setInitialLocationHint: (coords: Coordinates) => void;
  lastResult: RouteResponse | null;
  setLastResult: (result: RouteResponse | null) => void;
  isNavigationStarted: boolean;
  activeStopOrder: number | null;
  isDestinationActive: boolean;
  routeStopStatuses: Record<number, RouteStopStatus>;
  startNavigation: () => void;
  restartNavigation: () => void;
  selectRouteStop: (order: number) => void;
  selectRouteDestination: () => void;
  markRouteStop: (order: number, status: RouteStopStatus) => void;
  resetNavigation: () => void;
}

const StopsContext = createContext<StopsContextValue | null>(null);

let nextId = 0;

function normalizeStop(stop: Partial<Stop> & { id: string; address: string }): Stop {
  return {
    id: stop.id,
    address: stop.address,
    description: stop.description ?? '',
    placeName: stop.placeName ?? '',
    client: stop.client ?? null,
    tags: stop.tags ?? [],
  };
}

function parsePersisted(raw: string): PersistedState {
  const parsed = JSON.parse(raw);
  if (Array.isArray(parsed)) {
    // formato antigo: só o array de stops, sem description/origin/destination
    return {
      stops: parsed.map(normalizeStop),
      origin: '',
      destination: '',
      destinationMode: 'none',
      fixedFirst: null,
      fixedLast: null,
    };
  }
  return {
    stops: (parsed.stops ?? []).map(normalizeStop),
    origin: parsed.origin ?? '',
    destination: parsed.destination ?? '',
    destinationMode: parsed.destinationMode ?? 'none',
    fixedFirst: parsed.fixedFirst ?? null,
    fixedLast: parsed.fixedLast ?? null,
  };
}

export function StopsProvider({ children }: { children: ReactNode }) {
  const [stops, setStops] = useState<Stop[]>([]);
  const [isHydrated, setIsHydrated] = useState(false);
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [destinationMode, setDestinationModeState] = useState<DestinationMode>('none');
  const [fixedFirst, setFixedFirst] = useState<string | null>(null);
  const [fixedLast, setFixedLast] = useState<string | null>(null);
  // Não persistido: começa pela origem/localização atual e depois acompanha a
  // última parada escolhida para orientar o autocomplete e a próxima abertura do mapa.
  const [locationHint, setLocationHintState] = useState<Coordinates | null>(null);
  const [lastResult, setLastResult] = useState<RouteResponse | null>(null);
  const [isNavigationStarted, setIsNavigationStarted] = useState(false);
  const [activeStopOrder, setActiveStopOrder] = useState<number | null>(null);
  const [isDestinationActive, setIsDestinationActive] = useState(false);
  const [routeStopStatuses, setRouteStopStatuses] = useState<Record<number, RouteStopStatus>>({});
  const hasLoaded = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const stored = await AsyncStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed = parsePersisted(stored);
          setStops(parsed.stops);
          setOrigin(parsed.origin);
          setDestination(parsed.destination);
          setDestinationModeState(parsed.destinationMode);
          setFixedFirst(parsed.fixedFirst);
          setFixedLast(parsed.fixedLast);
          nextId = parsed.stops.reduce((max, stop) => Math.max(max, Number(stop.id) || 0), 0);
        }
      } finally {
        hasLoaded.current = true;
        setIsHydrated(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (!hasLoaded.current) return;
    const state: PersistedState = {
      stops,
      origin,
      destination,
      destinationMode,
      fixedFirst,
      fixedLast,
    };
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
  }, [stops, origin, destination, destinationMode, fixedFirst, fixedLast]);

  function addStop(address: string) {
    nextId += 1;
    setStops((prev) => [...prev, normalizeStop({ id: String(nextId), address })]);
  }

  function addStops(items: { address: string; description: string }[], mode: 'add' | 'replace') {
    const newStops: Stop[] = items.map((item) => {
      nextId += 1;
      return normalizeStop({
        id: String(nextId),
        address: item.address,
        description: item.description,
      });
    });
    setStops((prev) => (mode === 'replace' ? newStops : [...prev, ...newStops]));
  }

  function removeStop(id: string) {
    const removed = stops.find((stop) => stop.id === id);
    setStops((prev) => prev.filter((stop) => stop.id !== id));
    if (removed) {
      setFixedFirst((prev) => (prev === removed.address ? null : prev));
      setFixedLast((prev) => (prev === removed.address ? null : prev));
    }
  }

  function updateStopDescription(id: string, description: string) {
    setStops((prev) => prev.map((stop) => (stop.id === id ? { ...stop, description } : stop)));
  }

  function updateStop(id: string, patch: Partial<Omit<Stop, 'id'>>) {
    setStops((prev) => prev.map((stop) => (stop.id === id ? { ...stop, ...patch } : stop)));
  }

  function toggleFixedFirst(address: string) {
    setFixedFirst((prev) => (prev === address ? null : address));
    setFixedLast((prev) => (prev === address ? null : prev));
  }

  function toggleFixedLast(address: string) {
    setFixedLast((prev) => (prev === address ? null : address));
    setFixedFirst((prev) => (prev === address ? null : prev));
  }

  function setDestinationMode(mode: DestinationMode) {
    setDestinationModeState(mode);
    if (mode === 'none') {
      setDestination('');
    }
  }

  function loadSavedRoute(route: {
    stops: Stop[];
    origin: string;
    destination: string;
    destinationMode: DestinationMode;
    fixedFirst: string | null;
    fixedLast: string | null;
    result: RouteResponse;
  }) {
    const restoredStops = route.stops.map(normalizeStop);
    nextId = Math.max(
      nextId,
      ...restoredStops.map((stop) => Number(stop.id) || 0),
    );
    setStops(restoredStops);
    setOrigin(route.origin);
    setDestination(route.destination);
    setDestinationModeState(route.destinationMode);
    setFixedFirst(route.fixedFirst);
    setFixedLast(route.fixedLast);
    setLastResult(route.result);
    setLocationHintState(null);
    resetNavigation();
  }

  function setLocationHint(coords: Coordinates) {
    // Mantém como referência a parada mais recente escolhida pelo usuário.
    setLocationHintState(coords);
  }

  function setInitialLocationHint(coords: Coordinates) {
    // Inicializa a referência com a origem ou localização atual, sem substituir
    // uma parada que o usuário tenha escolhido enquanto a geocodificação ocorria.
    setLocationHintState((prev) => prev ?? coords);
  }

  function clearAll() {
    setStops([]);
    setOrigin('');
    setDestination('');
    setDestinationModeState('none');
    setFixedFirst(null);
    setFixedLast(null);
    setLocationHintState(null);
    setLastResult(null);
    resetNavigation();
  }

  function clearStops() {
    setStops([]);
    setFixedFirst(null);
    setFixedLast(null);
    setLastResult(null);
    resetNavigation();
  }

  function resetNavigation() {
    setIsNavigationStarted(false);
    setActiveStopOrder(null);
    setIsDestinationActive(false);
    setRouteStopStatuses({});
  }

  function startNavigation() {
    const firstStop = lastResult?.optimized_route
      .slice()
      .sort((a, b) => a.order - b.order)[0];
    setRouteStopStatuses({});
    setActiveStopOrder(firstStop?.order ?? null);
    setIsDestinationActive(!firstStop && !!lastResult?.destination);
    setIsNavigationStarted(true);
  }

  function restartNavigation() {
    if (!isNavigationStarted) {
      resetNavigation();
      return;
    }
    const firstStop = lastResult?.optimized_route
      .slice()
      .sort((a, b) => a.order - b.order)[0];
    setRouteStopStatuses({});
    setActiveStopOrder(firstStop?.order ?? null);
    setIsDestinationActive(!firstStop && !!lastResult?.destination);
  }

  function selectRouteStop(order: number) {
    if (!isNavigationStarted || !lastResult?.optimized_route.some((stop) => stop.order === order)) {
      return;
    }
    setIsDestinationActive(false);
    setActiveStopOrder(order);
  }

  function selectRouteDestination() {
    if (!isNavigationStarted || !lastResult?.destination) return;
    setActiveStopOrder(null);
    setIsDestinationActive(true);
  }

  function markRouteStop(order: number, status: RouteStopStatus) {
    const nextStatuses = { ...routeStopStatuses, [order]: status };
    setRouteStopStatuses(nextStatuses);
    const orderedStops = lastResult?.optimized_route.slice().sort((a, b) => a.order - b.order) ?? [];
    const currentIndex = orderedStops.findIndex((stop) => stop.order === order);
    const nextStop = [
      ...orderedStops.slice(currentIndex + 1),
      ...orderedStops.slice(0, currentIndex + 1),
    ].find((stop) => !nextStatuses[stop.order]);
    setActiveStopOrder(nextStop?.order ?? null);
    const destinationIsNext = !nextStop && !!lastResult?.destination;
    setIsDestinationActive(destinationIsNext);
  }

  return (
    <StopsContext.Provider
      value={{
        stops,
        isHydrated,
        addStop,
        addStops,
        removeStop,
        updateStopDescription,
        updateStop,
        clearStops,
        clearAll,
        origin,
        setOrigin,
        destination,
        setDestination,
        destinationMode,
        setDestinationMode,
        loadSavedRoute,
        fixedFirst,
        toggleFixedFirst,
        fixedLast,
        toggleFixedLast,
        locationHint,
        setLocationHint,
        setInitialLocationHint,
        lastResult,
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
      }}
    >
      {children}
    </StopsContext.Provider>
  );
}

export function useStops(): StopsContextValue {
  const ctx = useContext(StopsContext);
  if (!ctx) {
    throw new Error('useStops deve ser usado dentro de StopsProvider');
  }
  return ctx;
}
