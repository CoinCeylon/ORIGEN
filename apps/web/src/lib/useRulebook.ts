'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useProduct } from './ProductContext';

export function useRulebook() {
  const { product } = useProduct();
  return useQuery({
    queryKey: ['rulebook', product],
    queryFn: () => api.rulebook(product),
    staleTime: Infinity,
  });
}
