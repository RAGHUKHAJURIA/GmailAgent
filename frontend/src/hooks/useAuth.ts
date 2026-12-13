import { useQuery, useQueryClient } from '@tanstack/react-query';
import { get, mutate, setCsrf, api } from '../services/api';
import type { User } from '../types';
import { useEffect } from 'react';
import axios from 'axios';
export function useAuth() {
  const client = useQueryClient();
  useEffect(() => {
    const expire = () => {
      setCsrf('');
      client.setQueryData(['auth'], null);
    };
    window.addEventListener('session-expired', expire);
    return () => window.removeEventListener('session-expired', expire);
  }, [client]);
  const query = useQuery({
    queryKey: ['auth'],
    queryFn: async () => {
      const data = await get<{ user: User; csrfToken: string }>('/auth/me');
      setCsrf(data.csrfToken);
      return data.user;
    },
    retry: false,
    staleTime: 300000,
  });
  return {
    ...query,
    connect: () => {
      window.location.href = `${api.defaults.baseURL}/auth/google`;
    },
    leave: async (disconnect = false) => {
      try {
        await mutate('post', `/auth/${disconnect ? 'disconnect' : 'logout'}`);
      } catch (error) {
        if (
          axios.isAxiosError(error) &&
          error.response?.data?.error?.code === 'REVOCATION_FAILED'
        ) {
          setCsrf('');
          client.clear();
          window.location.assign('/login?error=revocation_failed');
          return;
        }
        throw error;
      }
      setCsrf('');
      client.clear();
      window.location.assign('/login');
    },
  };
}
