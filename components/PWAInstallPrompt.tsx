"use client";

import { useState, useEffect } from "react";
import { Smartphone, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function PWAInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const [instalada, setInstalada] = useState(false);

  useEffect(() => {
    // Verificar si ya está instalada
    if (window.matchMedia("(display-mode: standalone)").matches) {
      setInstalada(true);
      return;
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      // Mostrar después de 5 segundos
      setTimeout(() => setShowPrompt(true), 5000);
    };

    window.addEventListener("beforeinstallprompt", handler);
    
    const installedHandler = () => {
      setInstalada(true);
      setShowPrompt(false);
    };
    window.addEventListener("appinstalled", installedHandler);

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", installedHandler);
    };
  }, []);

  async function instalar() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const result = await deferredPrompt.userChoice;
    if (result.outcome === "accepted") {
      setInstalada(true);
    }
    setDeferredPrompt(null);
    setShowPrompt(false);
  }

  if (instalada || !showPrompt) return null;

  return (
    <div className="cristal tono-verde fixed bottom-20 left-1/2 -translate-x-1/2 z-40 px-4 py-3 rounded-xl flex items-center gap-3 shadow-lg animate-bounce">
      <Smartphone size={18} strokeWidth={1.6} className="shrink-0" />
      <div>
        <p className="text-xs font-bold">Instalar BuscayCurra</p>
        <p className="text-[10px] opacity-80">Acceso rápido + notificaciones</p>
      </div>
      <button onClick={instalar} className="boton-neon text-[11px] px-3 !min-h-[40px]">
        Instalar
      </button>
      <button onClick={() => setShowPrompt(false)} className="opacity-60"><X size={14} strokeWidth={2} /></button>
    </div>
  );
}
