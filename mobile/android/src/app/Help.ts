import type { Message } from '../core/Models';
import { L10n, t } from '../ui/L10n';

/**
 * Where people find help, the privacy policy and a way to report something: the app's own pages on
 * tucano.sh, in the language the app is in, and an e-mail that a person answers. (Help.swift)
 */
export const Help = {
  EMAIL: 'contato@tucano.sh',

  get privacy(): string {
    return L10n.isEnglish ? 'https://tucano.sh/en/privacy/' : 'https://tucano.sh/privacidade/';
  },
  get support(): string {
    return L10n.isEnglish ? 'https://tucano.sh/en/support/' : 'https://tucano.sh/suporte/';
  },

  /** Where a Tucano shows the QR code (and the link) that connects this phone. */
  get whereToConnect(): string {
    return t('No computador: Configurações › Celular › Seu iPhone › Conectar meu iPhone. Num servidor ou no Tucano Pro: no navegador, Configurações › Pessoas › Conectar um celular.');
  },

  /** An e-mail to us about a reply or a message: what it said, who said it, where (a mailto: link). */
  report(message: Pick<Message, 'id' | 'text'>, by: string, server: string): string {
    return mail(
      t('Denúncia: uma mensagem no Tucano'),
      t('Conte o que há de errado com esta mensagem (opcional):\n\n\n---\nDe: %@\nTucano: %@\nMensagem: %@\n\n%@', by, server, message.id, message.text),
    );
  },

  /** An e-mail to us about anything: abuse, a problem, a question. */
  get contact(): string {
    return mail(t('Tucano no Android'), '');
  },
};

function mail(subject: string, body: string): string {
  return `mailto:${Help.EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.slice(0, 4000))}`;
}
