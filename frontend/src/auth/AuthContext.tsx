import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchMe, login as apiLogin } from '../api/resources';
import { EVENTO_SEM_PERMISSAO, tokenStore } from '../api/client';
import type { Pode } from '../lib/permissoes';
import type { SessionUser } from '../types';

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  /** Há sessão, mas não deu para falar com o servidor. */
  semConexao: boolean;
  isAdmin: boolean;
  /**
   * O usuário pode? Serve para mostrar ou esconder; quem barra de verdade é a
   * API, que confere a permissão em toda requisição.
   */
  pode: Pode;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  /** Relê o usuário e as permissões. */
  recarregar: () => Promise<void>;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

const mesmoAcesso = (a: SessionUser, b: SessionUser) =>
  a.is_admin === b.is_admin && [...a.permissoes].sort().join() === [...b.permissoes].sort().join();

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [semConexao, setSemConexao] = useState(false);
  const atual = useRef<SessionUser | null>(null);
  atual.current = user;

  const recarregar = useCallback(async () => {
    const token = tokenStore.get();
    if (!token) return;
    try {
      const novo = await fetchMe();
      if (tokenStore.get() !== token) return; // saiu ou trocou de usuário no meio
      setSemConexao(false);
      const antes = atual.current;
      if (antes?.id === novo.id && mesmoAcesso(antes, novo)) return;
      setUser(novo);
      // O que foi carregado com o acesso antigo não vale mais.
      queryClient.removeQueries({ type: 'inactive' });
      void queryClient.invalidateQueries();
    } catch {
      // 401 já foi tratado no cliente HTTP (volta ao login). Falha de rede ou do
      // servidor não encerra a sessão.
      if (tokenStore.get() && !atual.current) setSemConexao(true);
    }
  }, [queryClient]);

  useEffect(() => {
    void recarregar().finally(() => setLoading(false));
  }, [recarregar]);

  // Permissão alterada enquanto a tela estava aberta: percebe ao voltar para a
  // aba e quando a API recusa alguma coisa.
  useEffect(() => {
    const reler = () => void recarregar();
    window.addEventListener('focus', reler);
    window.addEventListener(EVENTO_SEM_PERMISSAO, reler);
    return () => {
      window.removeEventListener('focus', reler);
      window.removeEventListener(EVENTO_SEM_PERMISSAO, reler);
    };
  }, [recarregar]);

  const login = useCallback(
    async (username: string, password: string) => {
      const { token, user } = await apiLogin(username, password);
      queryClient.clear(); // nada do usuário anterior
      tokenStore.set(token);
      setSemConexao(false);
      setUser(user);
    },
    [queryClient],
  );

  const logout = useCallback(() => {
    tokenStore.clear();
    setSemConexao(false);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo<AuthState>(() => {
    const permissoes = new Set(user?.permissoes);
    const isAdmin = !!user?.is_admin;
    return {
      user,
      loading,
      semConexao,
      isAdmin,
      pode: (modulo, acao) => isAdmin || permissoes.has(`${modulo}:${acao}`),
      login,
      logout,
      recarregar,
    };
  }, [user, loading, semConexao, login, logout, recarregar]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
