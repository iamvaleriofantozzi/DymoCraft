import en from "./locales/en.json";
import it from "./locales/it.json";

export const SUPPORTED_LOCALES = [
  { code: "en", label: "English", bcp47: "en-US" },
  { code: "it", label: "Italiano", bcp47: "it-IT" },
] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number]["code"];
export type TranslationKey = keyof typeof en;
export type TranslationParams = Record<string, string | number>;

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "dymocraft:locale";

const dictionaries: Record<Locale, Record<TranslationKey, string>> = {
  en,
  it,
};

export function isSupportedLocale(value: unknown): value is Locale {
  return typeof value === "string" && SUPPORTED_LOCALES.some((item) => item.code === value);
}

export function loadStoredLocale(): Locale {
  try {
    const raw = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isSupportedLocale(raw)) return raw;
  } catch {
    // Ignore storage errors in restricted environments.
  }
  return DEFAULT_LOCALE;
}

export function saveStoredLocale(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export function getBcp47(locale: Locale): string {
  return SUPPORTED_LOCALES.find((item) => item.code === locale)?.bcp47 ?? "en-US";
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams
): string {
  const dict = dictionaries[locale] ?? dictionaries[DEFAULT_LOCALE];
  const template = dict[key] ?? dictionaries[DEFAULT_LOCALE][key] ?? key;
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    name in params ? String(params[name]) : `{{${name}}}`
  );
}
