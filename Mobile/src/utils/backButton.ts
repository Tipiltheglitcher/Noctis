import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

type Handler = () => void;

/** Ce qui est ouvert à l'écran, du plus ancien au plus récent. */
const stack: Handler[] = [];

/**
 * Bouton (ou geste) Retour d'Android : ferme d'abord la fenêtre ouverte, puis revient à l'accueil, puis
 * met l'app en arrière-plan. Avant, il fermait Noctis depuis n'importe quel écran.
 */
if (Capacitor.isNativePlatform()) {
  void App.addListener('backButton', () => {
    const top = stack[stack.length - 1];
    if (top) top();
    else void App.minimizeApp();
  });
}

/** Tant que `active` est vrai, le bouton Retour appelle `onBack`. */
export function useBackHandler(active: boolean, onBack: Handler): void {
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => {
    if (!active) return;
    const handler = () => latest.current();
    stack.push(handler);
    return () => {
      stack.splice(stack.indexOf(handler), 1);
    };
  }, [active]);
}
