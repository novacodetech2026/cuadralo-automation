import type { AccountLanguage } from './account';
import type { ThemeId } from '../theme/themes';

export interface ThemeOptionTranslation {
  name: string;
  description: string;
}

export interface ThemeTranslations {
  sectionLabel: string;
  sectionHint: string;
  selectedBadge: string;
  systemBadge: string;
  wcagBadge: string;
  groupAriaLabel: string;
  options: Record<ThemeId, ThemeOptionTranslation>;
}

export const themeTranslations: Record<AccountLanguage, ThemeTranslations> = {
  es: {
    sectionLabel: 'Tema de la interfaz',
    sectionHint: 'Elige cómo se ve Cuadralo. El cambio se aplica al instante y se guarda en tu cuenta.',
    selectedBadge: 'Activo',
    systemBadge: 'Sistema',
    wcagBadge: 'WCAG AA',
    groupAriaLabel: 'Seleccionar tema de la interfaz',
    options: {
      default: {
        name: 'Predeterminado',
        description: 'Estilo original blanco y azul de Cuadralo.',
      },
      light: {
        name: 'Claro',
        description: 'Lienzo blanco puro con contrastes limpios.',
      },
      dark: {
        name: 'Oscuro',
        description: 'Superficies oscuras diseñadas para poca luz.',
      },
      auto: {
        name: 'Automático',
        description: 'Sigue automáticamente el modo de tu dispositivo.',
      },
      'high-contrast': {
        name: 'Alto contraste',
        description: 'Máxima legibilidad y bordes definidos (WCAG AA).',
      },
      ocean: {
        name: 'Azul océano',
        description: 'Tonos marinos serenos y acentos celestes.',
      },
      forest: {
        name: 'Verde bosque',
        description: 'Paleta natural en verdes suaves y esmeralda.',
      },
      purple: {
        name: 'Morado',
        description: 'Lavanda sutil con acentos violeta intenso.',
      },
    },
  },
  en: {
    sectionLabel: 'Interface theme',
    sectionHint: 'Choose how Cuadralo looks. Changes apply immediately and sync with your account.',
    selectedBadge: 'Active',
    systemBadge: 'System',
    wcagBadge: 'WCAG AA',
    groupAriaLabel: 'Select interface theme',
    options: {
      default: {
        name: 'Default',
        description: 'Original white and blue Cuadralo look.',
      },
      light: {
        name: 'Light',
        description: 'Crisp pure-white canvas with clean contrasts.',
      },
      dark: {
        name: 'Dark',
        description: 'Deep slate surfaces built for low-light focus.',
      },
      auto: {
        name: 'Automatic',
        description: 'Follows your device appearance automatically.',
      },
      'high-contrast': {
        name: 'High contrast',
        description: 'Maximum legibility and crisp borders (WCAG AA).',
      },
      ocean: {
        name: 'Ocean blue',
        description: 'Serene marine tones with deep cerulean accents.',
      },
      forest: {
        name: 'Forest green',
        description: 'Balanced sage neutrals with rich emerald accents.',
      },
      purple: {
        name: 'Purple',
        description: 'Subtle lavender canvas with royal violet accents.',
      },
    },
  },
  pt: {
    sectionLabel: 'Tema da interface',
    sectionHint: 'Escolha a aparência do Cuadralo. A mudança é imediata e salva na sua conta.',
    selectedBadge: 'Ativo',
    systemBadge: 'Sistema',
    wcagBadge: 'WCAG AA',
    groupAriaLabel: 'Selecionar tema da interface',
    options: {
      default: {
        name: 'Padrão',
        description: 'Visual original branco e azul do Cuadralo.',
      },
      light: {
        name: 'Claro',
        description: 'Fundo branco puro com contrastes limpos.',
      },
      dark: {
        name: 'Escuro',
        description: 'Superfícies escuras confortáveis em pouca luz.',
      },
      auto: {
        name: 'Automático',
        description: 'Segue automaticamente a aparência do sistema.',
      },
      'high-contrast': {
        name: 'Alto contraste',
        description: 'Máxima legibilidade e bordas definidas (WCAG AA).',
      },
      ocean: {
        name: 'Azul oceano',
        description: 'Tons marinhos serenos com acentos cerúleos.',
      },
      forest: {
        name: 'Verde floresta',
        description: 'Paleta natural em tons sálvia e esmeralda.',
      },
      purple: {
        name: 'Roxo',
        description: 'Lavanda sutil com destaques violeta intenso.',
      },
    },
  },
  fr: {
    sectionLabel: "Thème de l'interface",
    sectionHint: "Choisissez l'apparence de Cuadralo. Le changement est immédiat et synchronisé.",
    selectedBadge: 'Actif',
    systemBadge: 'Système',
    wcagBadge: 'WCAG AA',
    groupAriaLabel: "Sélectionner le thème de l'interface",
    options: {
      default: {
        name: 'Par défaut',
        description: 'Style original blanc et bleu de Cuadralo.',
      },
      light: {
        name: 'Clair',
        description: 'Fond blanc pur aux contrastes nets.',
      },
      dark: {
        name: 'Sombre',
        description: 'Surfaces sombres pensées pour les environnements tamisés.',
      },
      auto: {
        name: 'Automatique',
        description: "Suit automatiquement le thème de votre appareil.",
      },
      'high-contrast': {
        name: 'Contraste élevé',
        description: 'Lisibilité maximale et bordures nettes (WCAG AA).',
      },
      ocean: {
        name: 'Bleu océan',
        description: 'Nuances marines apaisantes et accents azur.',
      },
      forest: {
        name: 'Vert forêt',
        description: 'Palette naturelle sauge et émeraude.',
      },
      purple: {
        name: 'Violet',
        description: 'Lavande subtile et accents violet profond.',
      },
    },
  },
  it: {
    sectionLabel: "Tema dell'interfaccia",
    sectionHint: 'Scegli aspetto e colori di Cuadralo. Applicazione immediata e salvata nel profilo.',
    selectedBadge: 'Attivo',
    systemBadge: 'Sistema',
    wcagBadge: 'WCAG AA',
    groupAriaLabel: "Seleziona il tema dell'interfaccia",
    options: {
      default: {
        name: 'Predefinito',
        description: 'Stile originale bianco e blu di Cuadralo.',
      },
      light: {
        name: 'Chiaro',
        description: 'Sfondo bianco puro con contrasti nitidi.',
      },
      dark: {
        name: 'Scuro',
        description: 'Superfici scure ideali con poca luce.',
      },
      auto: {
        name: 'Automatico',
        description: 'Segue automaticamente le impostazioni di sistema.',
      },
      'high-contrast': {
        name: 'Alto contrasto',
        description: 'Massima leggibilità e bordi definiti (WCAG AA).',
      },
      ocean: {
        name: 'Blu oceano',
        description: 'Tonalità marine rilassanti e accenti cerulei.',
      },
      forest: {
        name: 'Verde bosco',
        description: 'Palette naturale salvia e smeraldo.',
      },
      purple: {
        name: 'Viola',
        description: 'Lavanda delicata con accenti viola intenso.',
      },
    },
  },
  de: {
    sectionLabel: 'Design-Thema',
    sectionHint: 'Wähle das Erscheinungsbild von Cuadralo. Sofort aktiv und im Konto gespeichert.',
    selectedBadge: 'Aktiv',
    systemBadge: 'System',
    wcagBadge: 'WCAG AA',
    groupAriaLabel: 'Design-Thema auswählen',
    options: {
      default: {
        name: 'Standard',
        description: 'Originales weiß-blaues Cuadralo-Design.',
      },
      light: {
        name: 'Hell',
        description: 'Reines Weiß mit klaren Kontrasten.',
      },
      dark: {
        name: 'Dunkel',
        description: 'Dunkle Flächen für augenschonendes Arbeiten.',
      },
      auto: {
        name: 'Automatisch',
        description: 'Folgt automatisch den Systemeinstellungen.',
      },
      'high-contrast': {
        name: 'Hoher Kontrast',
        description: 'Maximale Lesbarkeit und klare Linien (WCAG AA).',
      },
      ocean: {
        name: 'Ozeanblau',
        description: 'Ruhige Meerestöne mit tiefen Blauakzenten.',
      },
      forest: {
        name: 'Waldgrün',
        description: 'Natürliche Salbei- und Smaragdnuancen.',
      },
      purple: {
        name: 'Violett',
        description: 'Sanftes Lavendel mit kräftigem Violett.',
      },
    },
  },
  nl: {
    sectionLabel: 'Thema van de interface',
    sectionHint: 'Kies hoe Cuadralo eruitziet. Direct toegepast en opgeslagen in je account.',
    selectedBadge: 'Actief',
    systemBadge: 'Systeem',
    wcagBadge: 'WCAG AA',
    groupAriaLabel: 'Kies interfacethema',
    options: {
      default: {
        name: 'Standaard',
        description: 'De originele wit-blauwe stijl van Cuadralo.',
      },
      light: {
        name: 'Licht',
        description: 'Helder wit canvas met strakke contrasten.',
      },
      dark: {
        name: 'Donker',
        description: 'Donkere oppervlakken voor rust aan de ogen.',
      },
      auto: {
        name: 'Automatisch',
        description: 'Volgt automatisch de weergave van je apparaat.',
      },
      'high-contrast': {
        name: 'Hoog contrast',
        description: 'Maximale leesbaarheid en scherpe randen (WCAG AA).',
      },
      ocean: {
        name: 'Oceaanblauw',
        description: 'Rustige zeetinten met diepblauwe accenten.',
      },
      forest: {
        name: 'Bosgroen',
        description: 'Natuurlijke salie- en smaragdgroene tinten.',
      },
      purple: {
        name: 'Paars',
        description: 'Subtiel lavendel met krachtige paarse accenten.',
      },
    },
  },
  ht: {
    sectionLabel: 'Tèm entèfas la',
    sectionHint: 'Chwazi jan Cuadralo parèt. Chanjman an aplike touswit epi li sove sou kont ou.',
    selectedBadge: 'Aktif',
    systemBadge: 'Sistèm',
    wcagBadge: 'WCAG AA',
    groupAriaLabel: 'Chwazi tèm entèfas la',
    options: {
      default: {
        name: 'Pa defo',
        description: 'Stil orijinal blan ak ble Cuadralo a.',
      },
      light: {
        name: 'Klè',
        description: 'Fon blan pwòp ak kontras klè.',
      },
      dark: {
        name: 'Nwa',
        description: 'Sifas nwa konfòtab pou kote ki pa gen anpil limyè.',
      },
      auto: {
        name: 'Otomatik',
        description: 'Swiv paramèt aparèy ou a otomatikman.',
      },
      'high-contrast': {
        name: 'Gwo kontras',
        description: 'Maksimòm lizibilite ak bòdi byen defini (WCAG AA).',
      },
      ocean: {
        name: 'Ble oseyan',
        description: 'Koulè maren kalm ak aksan ble fonse.',
      },
      forest: {
        name: 'Vè forè',
        description: 'Palèt natirèl ak vè dou epi emwòd.',
      },
      purple: {
        name: 'Mov',
        description: 'Lavann dou ak aksan vyolèt fonse.',
      },
    },
  },
};
