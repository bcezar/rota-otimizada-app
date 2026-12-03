import * as routesApi from '../api/routes';
import type { AddressValidationCandidate, Coordinates } from '../api/types';
import type { ParsedRow } from './parse';

export type AddressReviewStatus = 'pending' | 'checking' | 'found' | 'not_found' | 'unavailable' | 'confirmed';

export interface AddressReviewRow extends ParsedRow {
  id: string;
  originalAddress: string;
  status: AddressReviewStatus;
  candidates: AddressValidationCandidate[];
  confirmedCoordinates?: Coordinates;
}

export function createAddressReviewRows(rows: ParsedRow[]): AddressReviewRow[] {
  const createdAt = Date.now();
  return rows.map((row, index) => ({
    ...row,
    id: `address-review-${createdAt}-${index}`,
    originalAddress: row.address,
    status: 'pending',
    candidates: [],
  }));
}

export async function validateAddressRows(
  rows: AddressReviewRow[],
  locationHint?: Coordinates | null,
): Promise<AddressReviewRow[]> {
  if (!rows.length) return [];
  try {
    const response = await routesApi.validateAddresses(
      rows.map((row) => row.address),
      locationHint,
    );
    return rows.map((row, index) => {
      const result = response.results[index];
      if (!result) return { ...row, status: 'unavailable', candidates: [] };
      return {
        ...row,
        originalAddress: row.address,
        status: result.status,
        candidates: result.candidates,
      };
    });
  } catch {
    return rows.map((row) => ({ ...row, status: 'unavailable', candidates: [] }));
  }
}

export function confirmAddressCandidate(
  row: AddressReviewRow,
  candidate: AddressValidationCandidate,
): AddressReviewRow {
  return {
    ...row,
    address: candidate.address,
    status: 'confirmed',
    candidates: [],
    confirmedCoordinates: candidate.coordinates,
  };
}

export function editAddressReviewRow(row: AddressReviewRow, address: string): AddressReviewRow {
  return {
    ...row,
    address,
    originalAddress: address,
    status: 'pending',
    candidates: [],
    confirmedCoordinates: undefined,
  };
}
