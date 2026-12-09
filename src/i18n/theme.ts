import type { AccountLanguage } from './account';
import type { ThemeId } from '../theme/themes';

export interface ThemeOptionTranslation {
  name: string;
  description: string;
}

export interface PreferencesFormTranslations {
  saving: string;
  discardBtn: string;
  pendingBadge: string;
  retryBtn: string;
  saveErrorTitle: string;
  saveErrorFallback: string;
  invalidThemeError: string;
  invalidLanguageError: string;
  leaveModalTitle: string;
  leaveModalDescription: string;
  stayBtn: string;
  leaveConfirmBtn: string;
}

export interface ThemeTranslations {
  sectionLabel: string;
  sectionHint: string;
  selectedBadge: string;
  systemBadge: string;
  wcagBadge: string;
  groupAriaLabel: string;
  options: Record<ThemeId, ThemeOptionTranslation>;
  form: PreferencesFormTranslations;
}

export const themeTranslations: Record<AccountLanguage, ThemeTranslations> = {
  es: {
    sectionLabel: 'Tema de la interfaz',
    sectionHint: 'Elige cómo se ve Cuadralo. Los cambios se aplicarán al presionar «Guardar preferencias».',
    selectedBadge: 'Seleccionado',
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
    form: {
      saving: 'Guardando...',
      discardBtn: 'Descartar cambios',
      pendingBadge: 'Cambios sin guardar',
      retryBtn: 'Reintentar',
      saveErrorTitle: 'No se pudieron guardar tus preferencias',
      saveErrorFallback: 'Ocurrió un error al guardar. Tus preferencias anteriores siguen activas.',
      invalidThemeError: 'Selecciona un tema válido antes de guardar.',
      invalidLanguageError: 'Selecciona un idioma válido antes de guardar.',
      leaveModalTitle: '¿Salir sin guardar los cambios?',
      leaveModalDescription:
        'Tienes cambios pendientes en Preferencias que aún no se han guardado. Si sales ahora, se perderán y se mantendrá tu configuración actual.',
      stayBtn: 'Seguir editando',
      leaveConfirmBtn: 'Salir sin guardar',
    },
  },
  en: {
    sectionLabel: 'Interface theme',
    sectionHint: 'Choose how Cuadralo looks. Changes apply once you click "Save preferences".',
    selectedBadge: 'Selected',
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
    form: {
      saving: 'Saving...',
      discardBtn: 'Discard changes',
      pendingBadge: 'Unsaved changes',
      retryBtn: 'Retry',
      saveErrorTitle: 'Could not save your preferences',
      saveErrorFallback: 'An error occurred while saving. Your previous preferences remain active.',
      invalidThemeError: 'Please choose a valid theme before saving.',
      invalidLanguageError: 'Please choose a valid language before saving.',
      leaveModalTitle: 'Leave without saving changes?',
      leaveModalDescription:
        'You have unsaved changes in Preferences. If you leave now, they will be discarded and your current settings will stay active.',
      stayBtn: 'Keep editing',
      leaveConfirmBtn: 'Leave without saving',
    },
  },
  pt: {
    sectionLabel: 'Tema da interface',
    sectionHint: 'Escolha a aparência do Cuadralo. As alterações são aplicadas ao clicar em «Salvar preferências».',
    selectedBadge: 'Selecionado',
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
    form: {
      saving: 'Salvando...',
      discardBtn: 'Descartar alterações',
      pendingBadge: 'Alterações não salvas',
      retryBtn: 'Tentar novamente',
      saveErrorTitle: 'Não foi possível salvar suas preferências',
      saveErrorFallback: 'Ocorreu um erro ao salvar. Suas preferências anteriores continuam ativas.',
      invalidThemeError: 'Selecione um tema válido antes de salvar.',
      invalidLanguageError: 'Selecione um idioma válido antes de salvar.',
      leaveModalTitle: 'Sair sem salvar as alterações?',
      leaveModalDescription:
        'Você tem alterações não salvas em Preferências. Se sair agora, elas serão perdidas e sua configuração atual será mantida.',
      stayBtn: 'Continuar editando',
      leaveConfirmBtn: 'Sair sem salvar',
    },
  },
  fr: {
    sectionLabel: "Thème de l'interface",
    sectionHint: "Choisissez l'apparence de Cuadralo. Les changements s'appliquent en cliquant sur « Enregistrer ».",
    selectedBadge: 'Sélectionné',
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
    form: {
      saving: 'Enregistrement...',
      discardBtn: 'Annuler les modifications',
      pendingBadge: 'Modifications non enregistrées',
      retryBtn: 'Réessayer',
      saveErrorTitle: "Impossible d'enregistrer vos préférences",
      saveErrorFallback: "Une erreur s'est produite. Vos préférences précédentes restent actives.",
      invalidThemeError: 'Veuillez choisir un thème valide avant de enregistrer.',
      invalidLanguageError: 'Veuillez choisir une langue valide avant de enregistrer.',
      leaveModalTitle: 'Quitter sans enregistrer ?',
      leaveModalDescription:
        'Vous avez des modifications non enregistrées dans Préférences. Si vous quittez maintenant, elles seront perdues.',
      stayBtn: "Continuer l'édition",
      leaveConfirmBtn: 'Quitter sans enregistrer',
    },
  },
  it: {
    sectionLabel: "Tema dell'interfaccia",
    sectionHint: 'Scegli aspetto e colori di Cuadralo. Le modifiche si applicano quando premi «Salva preferenze».',
    selectedBadge: 'Selezionato',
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
    form: {
      saving: 'Salvataggio...',
      discardBtn: 'Annulla modifiche',
      pendingBadge: 'Modifiche non salvate',
      retryBtn: 'Riprova',
      saveErrorTitle: 'Impossibile salvare le preferenze',
      saveErrorFallback: 'Si è verificato un errore durante il salvataggio. Le impostazioni precedenti restano attive.',
      invalidThemeError: 'Seleziona un tema valido prima di salvare.',
      invalidLanguageError: 'Seleziona una lingua valida prima di salvare.',
      leaveModalTitle: 'Uscire senza salvare le modifiche?',
      leaveModalDescription:
        'Hai modifiche non salvate in Preferenze. Se esci ora, andranno perse e resteranno attive le impostazioni attuali.',
      stayBtn: 'Continua a modificare',
      leaveConfirmBtn: 'Esci senza salvare',
    },
  },
  de: {
    sectionLabel: 'Design-Thema',
    sectionHint: 'Wähle das Erscheinungsbild von Cuadralo. Änderungen werden erst beim Speichern übernommen.',
    selectedBadge: 'Ausgewählt',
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
    form: {
      saving: 'Wird gespeichert...',
      discardBtn: 'Änderungen verwerfen',
      pendingBadge: 'Ungespeicherte Änderungen',
      retryBtn: 'Erneut versuchen',
      saveErrorTitle: 'Einstellungen konnten nicht gespeichert werden',
      saveErrorFallback: 'Beim Speichern ist ein Fehler aufgetreten. Deine bisherigen Einstellungen bleiben aktiv.',
      invalidThemeError: 'Bitte wähle vor dem Speichern ein gültiges Design.',
      invalidLanguageError: 'Bitte wähle vor dem Speichern eine gültige Sprache.',
      leaveModalTitle: 'Ohne Speichern verlassen?',
      leaveModalDescription:
        'Du hast ungespeicherte Änderungen in den Einstellungen. Wenn du jetzt gehst, gehen sie verloren.',
      stayBtn: 'Weiter bearbeiten',
      leaveConfirmBtn: 'Ohne Speichern verlassen',
    },
  },
  nl: {
    sectionLabel: 'Thema van de interface',
    sectionHint: 'Kies hoe Cuadralo eruitziet. Wijzigingen worden toegepast zodra je op «Voorkeuren opslaan» klikt.',
    selectedBadge: 'Geselecteerd',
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
    form: {
      saving: 'Opslaan...',
      discardBtn: 'Wijzigingen annuleren',
      pendingBadge: 'Niet-opgeslagen wijzigingen',
      retryBtn: 'Opnieuw proberen',
      saveErrorTitle: 'Kan voorkeuren niet opslaan',
      saveErrorFallback: 'Er is een fout opgetreden tijdens het opslaan. Je vorige voorkeuren blijven actief.',
      invalidThemeError: 'Kies een geldig thema voordat je opslaat.',
      invalidLanguageError: 'Kies een geldige taal voordat je opslaat.',
      leaveModalTitle: 'Verlaten zonder op te slaan?',
      leaveModalDescription:
        'Je hebt niet-opgeslagen wijzigingen in Voorkeuren. Als je nu vertrekt, gaan deze verloren.',
      stayBtn: 'Verder bewerken',
      leaveConfirmBtn: 'Verlaten zonder opslaan',
    },
  },
  ht: {
    sectionLabel: 'Tèm entèfas la',
    sectionHint: 'Chwazi jan Cuadralo parèt. Chanjman yo ap aplike lè ou peze «Anrejistre preferans yo».',
    selectedBadge: 'Chwazi',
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
    form: {
      saving: 'Ap anrejistre...',
      discardBtn: 'Anile chanjman yo',
      pendingBadge: 'Chanjman ki poko anrejistre',
      retryBtn: 'Eseye ankò',
      saveErrorTitle: 'Pa kapab anrejistre preferans ou yo',
      saveErrorFallback: 'Gen yon erè pandan anrejistreman an. Ansyen preferans ou yo rete aktif.',
      invalidThemeError: 'Chwazi yon tèm ki valab anvan ou anrejistre.',
      invalidLanguageError: 'Chwazi yon lang ki valab anvan ou anrejistre.',
      leaveModalTitle: 'Soti san anrejistre chanjman yo?',
      leaveModalDescription:
        'Ou gen chanjman ki poko anrejistre nan Preferans. Si ou soti kounye a, yo ap pèdi epi ansyen paramèt yo ap rete.',
      stayBtn: 'Kontinye modifye',
      leaveConfirmBtn: 'Soti san anrejistre',
    },
  },
};
