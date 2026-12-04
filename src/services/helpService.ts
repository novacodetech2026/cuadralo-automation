import { getActiveLanguage, i18n } from '../i18n';
import { requireSupabase } from '../lib/supabaseClient';
import { translateSupabaseError } from './supabaseErrors';

export interface HelpChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export const helpService = {
  async askHelp(
    businessId: string,
    messages: HelpChatMessage[]
  ): Promise<string> {
    const client = requireSupabase();
    const { data, error } = await client.functions.invoke<{ text?: string }>(
      'cuadralo-help',
      {
        body: {
          businessId,
          messages: messages.slice(-8),
          language: getActiveLanguage(),
        },
      }
    );

    if (error || typeof data?.text !== 'string') {
      throw new Error(
        translateSupabaseError(
          error,
          i18n.t('account.helpSection.assistantUnavailable')
        )
      );
    }

    return data.text;
  },
};
