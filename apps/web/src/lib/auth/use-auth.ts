'use client';

import { useContext } from 'react';
import { AuthContext, type AuthContexto } from './auth-provider';

export function useAuth(): AuthContexto {
  const contexto = useContext(AuthContext);
  if (!contexto) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return contexto;
}
