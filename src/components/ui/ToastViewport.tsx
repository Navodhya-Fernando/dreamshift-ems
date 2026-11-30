"use client";

import React, { useEffect, useState } from 'react';
import Icon from '@/components/ui/Icon';
import type { ToastPayload } from '@/lib/toast';

type ToastItem = ToastPayload & { id: number };


export default function ToastViewport() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<ToastPayload>).detail;
      if (!detail?.message) return;

      const id = Date.now() + Math.floor(Math.random() * 1000);
      setItems((prev) => [...prev, { ...detail, id }]);

      window.setTimeout(() => {
        setItems((prev) => prev.filter((item) => item.id !== id));
      }, 3200);
    };

    window.addEventListener('dreamshift:toast', onToast);
    return () => window.removeEventListener('dreamshift:toast', onToast);
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="true">
      {items.map((item) => {
        return (
          <div key={item.id} className={`toast-item toast-${item.type}`} role={item.type === 'error' ? 'alert' : 'status'}>
            <Icon name={item.type} size={17} />
            <span>{item.message}</span>
          </div>
        );
      })}
    </div>
  );
}
