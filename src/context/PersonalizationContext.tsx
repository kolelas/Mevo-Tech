import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CustomerBehaviorEventType, TailoredExperiencePayload } from '../types';
import { api } from '../services/api';
import { useAuth } from './AuthContext';
import { useCart } from './CartContext';

interface TrackPayload {
  type: CustomerBehaviorEventType;
  productId?: string;
  category?: string;
  brand?: string;
  searchQuery?: string;
  couponCode?: string;
  adOfferId?: string;
}

interface PersonalizationContextType {
  experience: TailoredExperiencePayload | null;
  isLoading: boolean;
  refreshExperience: (contextCategory?: string) => Promise<void>;
  trackEvent: (payload: TrackPayload) => Promise<void>;
}

const PersonalizationContext = createContext<PersonalizationContextType | undefined>(undefined);

export const PersonalizationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { customer } = useAuth();
  const { cartSessionId, items, wishlist } = useCart();
  const [experience, setExperience] = useState<TailoredExperiencePayload | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const lastCategoryRef = useRef<string | undefined>(undefined);

  const refreshExperience = useCallback(
    async (contextCategory?: string) => {
      if (contextCategory !== undefined) {
        lastCategoryRef.current = contextCategory || undefined;
      }
      setIsLoading(true);
      try {
        const exp = await api.getPersonalizedExperience({
          sessionId: cartSessionId,
          contextCategory: contextCategory !== undefined ? contextCategory : lastCategoryRef.current,
        });
        setExperience(exp);
      } catch (err) {
        console.warn('Could not refresh personalized storefront experience:', err);
      } finally {
        setIsLoading(false);
      }
    },
    [cartSessionId]
  );

  const cartSignature = items.map((i) => `${i.productId}:${i.quantity}`).join(',');

  // Refresh when customer auth, cart contents, or wishlist changes (after a brief debounce so sync finishes)
  useEffect(() => {
    const timer = setTimeout(() => {
      refreshExperience();
    }, 650);
    return () => clearTimeout(timer);
  }, [customer?.id, cartSignature, wishlist.length, refreshExperience]);

  const trackEvent = useCallback(
    async (payload: TrackPayload) => {
      await api.trackBehaviorEvent({
        ...payload,
        sessionId: cartSessionId,
      });
      // Immediately refresh experience for high-intent signals
      if (
        payload.type === 'cart_add' ||
        payload.type === 'product_view' ||
        payload.type === 'category_view' ||
        payload.type === 'search' ||
        payload.type === 'wishlist_toggle' ||
        payload.type === 'coupon_apply'
      ) {
        await refreshExperience(payload.category);
      }
    },
    [cartSessionId, refreshExperience]
  );

  return (
    <PersonalizationContext.Provider
      value={{
        experience,
        isLoading,
        refreshExperience,
        trackEvent,
      }}
    >
      {children}
    </PersonalizationContext.Provider>
  );
};

export function usePersonalization(): PersonalizationContextType {
  const ctx = useContext(PersonalizationContext);
  if (!ctx) {
    return {
      experience: null,
      isLoading: false,
      refreshExperience: async () => {},
      trackEvent: async () => {},
    };
  }
  return ctx;
}
