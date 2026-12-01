function normalizeLocation(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('pt-BR');
}

/**
 * Client-side eligibility hint. The API remains responsible for confirming
 * distinct locations after geocoding the submitted addresses.
 */
export function hasAtLeastTwoDistinctRouteLocations(
  locations: readonly (string | null | undefined)[],
): boolean {
  const distinctLocations = new Set(
    locations
      .filter((location): location is string => typeof location === 'string')
      .map(normalizeLocation)
      .filter(Boolean),
  );

  return distinctLocations.size >= 2;
}
