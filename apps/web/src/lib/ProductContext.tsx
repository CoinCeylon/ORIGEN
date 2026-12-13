'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Product } from '@cop/shared';
import { DEFAULT_PRODUCT, PRODUCTS } from './products';

const STORAGE_KEY = 'cop.product';
type ProductContextValue = { product: Product; setProduct: (product: string) => void };
const ProductContext = createContext<ProductContextValue | null>(null);

export function ProductProvider({ children }: { children: ReactNode }) {
  const [product, setSelectedProduct] = useState<Product>(DEFAULT_PRODUCT as Product);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored && PRODUCTS.some((item) => item.id === stored && item.available)) setSelectedProduct(stored as Product);
    } catch {
      // Keep the default product when browser storage is unavailable.
    }
  }, []);

  const value = useMemo<ProductContextValue>(() => ({
    product,
    setProduct: (next) => {
      if (!PRODUCTS.some((item) => item.id === next && item.available)) return;
      setSelectedProduct(next as Product);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // The selection still applies for this page session.
      }
    },
  }), [product]);

  return <ProductContext.Provider value={value}>{children}</ProductContext.Provider>;
}

export function useProduct() {
  const value = useContext(ProductContext);
  if (!value) throw new Error('useProduct must be used inside ProductProvider');
  return value;
}
