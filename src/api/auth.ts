import { apiFetch } from './client';
import type { LoginResponse, UserResponse } from './types';

export type LoginMethod = 'email_code' | 'reviewer_password';

export function requestMagicLink(email: string): Promise<{ ok: boolean; auth_method: LoginMethod }> {
  return apiFetch<{ ok: boolean; auth_method: LoginMethod }>('/api/v1/auth/magic-request', {
    method: 'POST',
    body: { email, client: 'app' },
  });
}

export function reviewerLogin(email: string, password: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/v1/auth/reviewer-login', {
    method: 'POST',
    body: { email, password },
  });
}

export function loginWithGoogle(idToken: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/v1/auth/google/mobile', {
    method: 'POST',
    body: { id_token: idToken },
  });
}

export function verifyMagicCode(email: string, code: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/v1/auth/verify-code', {
    method: 'POST',
    body: { email, code },
  });
}

export function provisionalDevLogin(email: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: { email },
  });
}

export function exchangeMobileCode(code: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/v1/auth/mobile-exchange', {
    method: 'POST',
    body: { code },
  });
}

export function me(token: string): Promise<UserResponse> {
  return apiFetch<UserResponse>('/api/v1/auth/me', { token });
}
