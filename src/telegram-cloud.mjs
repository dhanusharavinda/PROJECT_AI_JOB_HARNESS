import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

export function cloudTelegram(env = process.env, fetchFn = fetch) {
  const token = env.CAREER_OPS_TELEGRAM_BOT_TOKEN?.trim();
  const chat = env.CAREER_OPS_TELEGRAM_CHAT_ID?.trim();
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(token ?? '') || !/^\d+$/.test(chat ?? '')) {
    throw new Error('Set CAREER_OPS_TELEGRAM_BOT_TOKEN and a private CAREER_OPS_TELEGRAM_CHAT_ID on the cloud worker.');
  }
  async function send(method, form) {
    form.set('chat_id', chat);
    try {
      const response = await fetchFn(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(30_000),
      });
      if (response.ok && (await response.json()).ok === true) return;
    } catch {
      // Native fetch errors can include the bot token in the request URL.
    }
    throw new Error('Telegram could not confirm delivery. Check the private bot connection and retry.');
  }
  return {
    sendText(text) {
      const form = new FormData();
      form.set('text', text);
      form.set('link_preview_options', '{"is_disabled":true}');
      return send('sendMessage', form);
    },
    async sendPdf(file, caption) {
      const form = new FormData();
      form.set('caption', caption);
      form.set('document', new Blob([await readFile(file)], { type: 'application/pdf' }), basename(file));
      await send('sendDocument', form);
    },
  };
}
