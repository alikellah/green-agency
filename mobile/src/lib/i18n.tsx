import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Alert, I18nManager } from 'react-native';
import { getItem, setItem, STORAGE_KEYS } from './storage';
import { common } from './locales/common';
import { client } from './locales/client';
import { energy } from './locales/energy';
import { scenarios } from './locales/scenarios';
import { admin } from './locales/admin';
import { hardware } from './locales/hardware';

export type Lang = 'fr' | 'en' | 'ar';
type Dict = Record<string, string>;
export type LocaleModule = Record<Lang, Dict>;

export const LANGUAGES: { code: Lang; label: string; native: string }[] = [
  { code: 'fr', label: 'Français', native: 'Français' },
  { code: 'en', label: 'English', native: 'English' },
  { code: 'ar', label: 'العربية', native: 'العربية' },
];

const MODULES: LocaleModule[] = [common, client, energy, scenarios, admin, hardware];

const DICTS: Record<Lang, Dict> = { fr: {}, en: {}, ar: {} };
for (const m of MODULES) {
  (Object.keys(DICTS) as Lang[]).forEach((l) => Object.assign(DICTS[l], m[l] ?? {}));
}

const LOCALES: Record<Lang, string> = { fr: 'fr-FR', en: 'en-GB', ar: 'ar-MA' };

// Langue courante accessible hors React (formatage de dates / nombres).
let currentLang: Lang = 'fr';
export const getLang = () => currentLang;
export const getLocale = () => LOCALES[currentLang];

export function translate(key: string, params?: Record<string, string | number>): string {
  let s = DICTS[currentLang][key] ?? DICTS.fr[key] ?? key;
  if (params) for (const k of Object.keys(params)) s = s.split(`{${k}}`).join(String(params[k]));
  return s;
}

interface I18nCtx {
  lang: Lang;
  locale: string;
  isRTL: boolean;
  setLang: (l: Lang) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const Ctx = createContext<I18nCtx>({
  lang: 'fr',
  locale: 'fr-FR',
  isRTL: false,
  setLang: () => undefined,
  t: translate,
});

export function I18nProvider({ children, onReady }: { children: React.ReactNode; onReady?: () => void }) {
  const [lang, setLangState] = useState<Lang>('fr');

  useEffect(() => {
    I18nManager.allowRTL(true);
    getItem(STORAGE_KEYS.lang).then((stored) => {
      if (stored === 'fr' || stored === 'en' || stored === 'ar') {
        currentLang = stored;
        setLangState(stored);
      }
      onReady?.();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setLang = useCallback((next: Lang) => {
    currentLang = next;
    setLangState(next);
    void setItem(STORAGE_KEYS.lang, next);
    const wantRTL = next === 'ar';
    if (I18nManager.isRTL !== wantRTL) {
      I18nManager.forceRTL(wantRTL);
      Alert.alert(translate('settings.restartTitle'), translate('settings.restartText'));
    }
  }, []);

  const value = useMemo<I18nCtx>(
    () => ({
      lang,
      locale: LOCALES[lang],
      isRTL: lang === 'ar',
      setLang,
      // Dépend de `lang` pour re-rendre tous les écrans au changement de langue.
      t: (key, params) => {
        let s = DICTS[lang][key] ?? DICTS.fr[key] ?? key;
        if (params) for (const k of Object.keys(params)) s = s.split(`{${k}}`).join(String(params[k]));
        return s;
      },
    }),
    [lang, setLang],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useI18n = () => useContext(Ctx);
/** Raccourci : const t = useT(); */
export const useT = () => useContext(Ctx).t;

