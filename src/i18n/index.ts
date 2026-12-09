import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { languages, type AccountLanguage } from './account';
import { de } from './locales/de';
import { en } from './locales/en';
import { es, type TranslationDictionary } from './locales/es';
import { fr } from './locales/fr';
import { ht } from './locales/ht';
import { it } from './locales/it';
import { nl } from './locales/nl';
import { pt } from './locales/pt';
import { recurringExpenseTranslations } from './recurringExpense';
import { growthInsightsTranslations } from './growthInsights';
import { themeTranslations } from './theme';

export const LANGUAGE_STORAGE_KEY = 'cuadralo.language';

export const LOCALE_BY_LANGUAGE: Record<AccountLanguage, string> = {
  es: 'es-DO',
  en: 'en-US',
  pt: 'pt-BR',
  fr: 'fr-FR',
  it: 'it-IT',
  de: 'de-DE',
  nl: 'nl-NL',
  ht: 'ht-HT',
};

const SUPPORTED_LANGUAGE_SET = new Set<string>(languages.map((item) => item.code));

export function normalizeAccountLanguage(
  value: string | null | undefined,
  fallback: AccountLanguage = 'es'
): AccountLanguage {
  if (!value || typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  if (SUPPORTED_LANGUAGE_SET.has(trimmed)) {
    return trimmed as AccountLanguage;
  }
  const base = trimmed.split('-')[0];
  if (SUPPORTED_LANGUAGE_SET.has(base)) {
    return base as AccountLanguage;
  }
  return fallback;
}

export function getLocaleForLanguage(language?: AccountLanguage | string): string {
  const normalized = normalizeAccountLanguage(language);
  return LOCALE_BY_LANGUAGE[normalized] ?? 'es-DO';
}

export function readStoredLanguage(): AccountLanguage {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved) return normalizeAccountLanguage(saved);
    }
  } catch {
    // Ignore storage access errors in restricted frames/tests
  }
  return 'es';
}

export function persistStoredLanguage(language: AccountLanguage): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    }
  } catch {
    // Ignore storage access errors
  }
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = language;
    }
  } catch {
    // Ignore DOM access errors in tests
  }
}

export const resources: Record<AccountLanguage, { translation: TranslationDictionary }> = {
  es: { translation: es },
  en: { translation: en },
  pt: { translation: pt },
  fr: { translation: fr },
  it: { translation: it },
  de: { translation: de },
  nl: { translation: nl },
  ht: { translation: ht },
};

for (const language of languages) {
  Object.assign(resources[language.code].translation, {
    recurringExpense: recurringExpenseTranslations[language.code],
    growthInsights: growthInsightsTranslations[language.code],
    theme: themeTranslations[language.code],
  });
}

const financialMessages = {"es":{"title":"Impuestos y descuentos","manual":"Solo se aplican a ventas manuales.","enable":"Activar impuestos","name":"Nombre del impuesto","rate":"Tasa (%)","inclusive":"Impuesto incluido en el precio","allow":"Permitir descuentos en ventas","discount":"Descuento","fixed":"Monto fijo","percentage":"Porcentaje","invalid":"Descuento inválido.","invalidTax":"Revisa el nombre y la tasa del impuesto (0–100%).","included":"Incluido","collected":"Impuestos recaudados","discounts":"Descuentos","net":"Ingresos sin impuestos","charged":"Total cobrado","tax":"Impuesto","summary":"Resumen","sale":"Venta","editBlocked":"La edición de ventas con impuestos aún no está disponible.","defaultPaymentLabel":"Método de pago predeterminado","defaultPaymentHint":"Opcional. Se usará por defecto al registrar ventas con IA cuando no indiques un método.","defaultPaymentNone":"Sin configurar (preguntar en cada venta)"},"en":{"title":"Taxes and discounts","manual":"Applies to manual sales only.","enable":"Enable taxes","name":"Tax name","rate":"Rate (%)","inclusive":"Tax included in price","allow":"Allow sales discounts","discount":"Discount","fixed":"Fixed amount","percentage":"Percentage","invalid":"Invalid discount.","invalidTax":"Check the tax name and rate (0–100%).","included":"Included","collected":"Taxes collected","discounts":"Discounts","net":"Revenue excluding tax","charged":"Total collected","tax":"Tax","summary":"Summary","sale":"Sale","editBlocked":"Editing taxed sales is not yet available.","defaultPaymentLabel":"Default payment method","defaultPaymentHint":"Optional. Used by default for AI sales when no payment method is specified.","defaultPaymentNone":"Not set (ask on each sale)"},"pt":{"title":"Impostos e descontos","manual":"Somente vendas manuais.","enable":"Ativar impostos","name":"Nome do imposto","rate":"Taxa (%)","inclusive":"Imposto incluído no preço","allow":"Permitir descontos","discount":"Desconto","fixed":"Valor fixo","percentage":"Percentual","invalid":"Desconto inválido.","invalidTax":"Verifique o nome e a taxa (0–100%).","included":"Incluído","collected":"Impostos arrecadados","discounts":"Descuentos","net":"Receita sem impostos","charged":"Total recebido","tax":"Imposto","summary":"Resumo","sale":"Venda","editBlocked":"A edição de vendas com impostos ainda não está disponível.","defaultPaymentLabel":"Método de pagamento padrão","defaultPaymentHint":"Opcional. Usado por padrão em vendas com IA quando você não informar o método.","defaultPaymentNone":"Não configurado (perguntar em cada venda)"},"fr":{"title":"Taxes et remises","manual":"Ventes manuelles uniquement.","enable":"Activer les taxes","name":"Nom de la taxe","rate":"Taux (%)","inclusive":"Taxe incluse dans le prix","allow":"Autoriser les remises","discount":"Remise","fixed":"Montant fixe","percentage":"Pourcentage","invalid":"Remise invalide.","invalidTax":"Vérifiez le nom et le taux (0–100 %).","included":"Inclus","collected":"Taxes collectées","discounts":"Remises","net":"Revenus hors taxes","charged":"Total encaissé","tax":"Taxe","summary":"Résumé","sale":"Vente","editBlocked":"La modification des ventes taxées est indisponible.","defaultPaymentLabel":"Mode de paiement par défaut","defaultPaymentHint":"Facultatif. Utilisé par défaut pour les ventes IA si aucun mode n'est précisé.","defaultPaymentNone":"Non défini (demander à chaque vente)"},"it":{"title":"Imposte e sconti","manual":"Solo vendite manuali.","enable":"Attiva imposte","name":"Nome imposta","rate":"Aliquota (%)","inclusive":"Imposta inclusa nel prezzo","allow":"Consenti sconti","discount":"Sconto","fixed":"Importo fisso","percentage":"Percentuale","invalid":"Sconto non valido.","invalidTax":"Verifica nome e aliquota (0–100%).","included":"Inclusa","collected":"Imposte riscosse","discounts":"Sconti","net":"Ricavi al netto delle imposte","charged":"Totale incassato","tax":"Imposta","summary":"Riepilogo","sale":"Vendita","editBlocked":"La modifica delle vendite tassate non è disponibile.","defaultPaymentLabel":"Metodo di pagamento predefinito","defaultPaymentHint":"Facoltativo. Usato di default nelle vendite AI quando non specifichi un metodo.","defaultPaymentNone":"Non configurato (chiedi a ogni vendita)"},"de":{"title":"Steuern und Rabatte","manual":"Nur für manuelle Verkäufe.","enable":"Steuern aktivieren","name":"Steuername","rate":"Steuersatz (%)","inclusive":"Steuer im Preis enthalten","allow":"Rabatte erlauben","discount":"Rabatt","fixed":"Festbetrag","percentage":"Prozentsatz","invalid":"Ungültiger Rabatt.","invalidTax":"Steuername und Satz prüfen (0–100 %).","included":"Enthalten","collected":"Erhobene Steuern","discounts":"Rabatte","net":"Umsatz ohne Steuern","charged":"Gesamteinnahmen","tax":"Steuer","summary":"Übersicht","sale":"Verkauf","editBlocked":"Steuerpflichtige Verkäufe können noch nicht bearbeitet werden.","defaultPaymentLabel":"Standard-Zahlungsmethode","defaultPaymentHint":"Optional. Wird bei KI-Verkäufen genutzt, wenn keine Zahlungsmethode genannt wird.","defaultPaymentNone":"Nicht festgelegt (bei jedem Verkauf fragen)"},"nl":{"title":"Belastingen en kortingen","manual":"Alleen handmatige verkopen.","enable":"Belastingen inschakelen","name":"Belastingnaam","rate":"Tarief (%)","inclusive":"Belasting inbegrepen","allow":"Kortingen toestaan","discount":"Korting","fixed":"Vast bedrag","percentage":"Percentage","invalid":"Ongeldige korting.","invalidTax":"Controleer naam en tarief (0–100%).","included":"Inbegrepen","collected":"Geïnde belastingen","discounts":"Kortingen","net":"Omzet zonder belasting","charged":"Totaal ontvangen","tax":"Belasting","summary":"Overzicht","sale":"Verkoop","editBlocked":"Belaste verkopen kunnen nog niet worden gewijzigd.","defaultPaymentLabel":"Standaard betaalmethode","defaultPaymentHint":"Optioneel. Standaard gebruikt bij AI-verkopen als je geen betaalmethode noemt.","defaultPaymentNone":"Niet ingesteld (bij elke verkoop vragen)"},"ht":{"title":"Taks ak rabè","manual":"Pou lavant manyèl sèlman.","enable":"Aktive taks","name":"Non taks la","rate":"To (%)","inclusive":"Taks enkli nan pri a","allow":"Pèmèt rabè","discount":"Rabè","fixed":"Montan fiks","percentage":"Pousantaj","invalid":"Rabè pa valab.","invalidTax":"Verifye non ak to taks la (0–100%).","included":"Enkli","collected":"Taks kolekte","discounts":"Rabè","net":"Revni san taks","charged":"Total resevwa","tax":"Taks","summary":"Rezime","sale":"Lavant","editBlocked":"Modifikasyon lavant ak taks poko disponib.","defaultPaymentLabel":"Mwayen peman pa defo","defaultPaymentHint":"Opsyonèl. Yo itilize li pa defo pou lavant IA lè ou pa di ki mwayen peman.","defaultPaymentNone":"Pa konfigire (mande pou chak lavant)"}};
for (const lang of Object.keys(financialMessages) as AccountLanguage[]) Object.assign(resources[lang].translation,{financial:financialMessages[lang]});
const initialLanguage = readStoredLanguage();

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources,
    lng: initialLanguage,
    fallbackLng: 'es',
    interpolation: {
      escapeValue: false,
    },
    returnNull: false,
    returnEmptyString: false,
  });
}

if (typeof document !== 'undefined' && document.documentElement) {
  document.documentElement.lang = initialLanguage;
}

export function getActiveLanguage(): AccountLanguage {
  return normalizeAccountLanguage(i18n.language || initialLanguage);
}

export async function changeAppLanguage(language: AccountLanguage): Promise<AccountLanguage> {
  const normalized = normalizeAccountLanguage(language);
  persistStoredLanguage(normalized);
  if (i18n.language !== normalized) {
    await i18n.changeLanguage(normalized);
  }
  return normalized;
}

export function useAppTranslation() {
  return useTranslation();
}

export { i18n, languages, type AccountLanguage, type TranslationDictionary };
