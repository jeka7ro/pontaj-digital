import React, { useState, useEffect } from "react";
import { Info } from "lucide-react";
import { Link } from "react-router-dom";

export default function CookieBanner() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    // Verificăm dacă utilizatorul a setat deja preferința (TDDDG Compliance)
    const consent = localStorage.getItem("cookie_consent");
    if (!consent) {
      setIsVisible(true);
    }
  }, []);

  const handleAccept = () => {
    localStorage.setItem("cookie_consent", "accepted");
    setIsVisible(false);
  };

  const handleReject = () => {
    localStorage.setItem("cookie_consent", "rejected");
    setIsVisible(false);
  };

  if (!isVisible) return null;

  return (
    <div
      role="region"
      aria-label="Preferințe cookies"
      className="fixed bottom-3 inset-x-3 sm:inset-x-6 max-w-4xl mx-auto z-[100] ui-glass-popover rounded-[22px] p-4 sm:p-5"
    >
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex gap-3.5 items-start min-w-0">
          <div className="w-9 h-9 tenant-soft tenant-text rounded-xl flex items-center justify-center shrink-0">
            <Info className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
              Ihre Privatsphäre ist uns wichtig
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
              Wir verwenden Cookies, um Ihnen das beste Nutzererlebnis zu bieten, den Datenverkehr zu analysieren und Inhalte zu personalisieren. Durch Klicken auf "Akzeptieren" stimmen Sie der Verwendung von Cookies gemäß unserer{" "}
              <Link to="/datenschutz" className="tenant-text font-medium hover:underline">
                Datenschutzerklärung
              </Link>
              {" "}zu.
            </p>
          </div>
        </div>
        {/* Conform TDDDG: Butoanele de Refuz și Accept trebuie să fie vizual echivalente ca greutate. */}
        <div className="flex gap-2.5 w-full sm:w-auto shrink-0">
          <button
            type="button"
            className="flex-1 sm:flex-none min-h-[44px] ui-btn-secondary rounded-xl text-sm"
            onClick={handleReject}
          >
            Ablehnen
          </button>
          <button
            type="button"
            className="flex-1 sm:flex-none min-h-[44px] px-5 py-2 ui-btn-primary rounded-xl font-semibold text-sm"
            onClick={handleAccept}
          >
            Akzeptieren
          </button>
        </div>
      </div>
    </div>
  );
}
