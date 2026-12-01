import * as Location from 'expo-location';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { Coordinates } from '../api/types';

/** Gets a nearby-search bias only when foreground location access was already granted. */
export function useDeviceLocationHint(): Coordinates | null {
  const [locationHint, setLocationHint] = useState<Coordinates | null>(null);

  useFocusEffect(useCallback(() => {
    let cancelled = false;

    async function refreshLocationHint() {
      const permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted) {
        if (!cancelled) setLocationHint(null);
        return;
      }

      const lastKnown = await Location.getLastKnownPositionAsync({});
      if (lastKnown && !cancelled) {
        setLocationHint({ lat: lastKnown.coords.latitude, lng: lastKnown.coords.longitude });
      }

      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (!cancelled) {
        setLocationHint({ lat: current.coords.latitude, lng: current.coords.longitude });
      }
    }

    void refreshLocationHint().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []));

  return locationHint;
}
