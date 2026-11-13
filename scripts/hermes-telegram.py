#!/usr/bin/env python3
"""Send harness messages through the existing Hermes private Telegram bot."""

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path


def config_value(hermes, key):
    result = subprocess.run(
        [hermes, 'config', 'get', key],
        capture_output=True, text=True, timeout=12, check=False,
    )
    return result.stdout.strip() if not result.returncode else ''


def private_target(hermes):
    home = config_value(hermes, 'TELEGRAM_HOME_CHANNEL')
    allowed_users = config_value(hermes, 'TELEGRAM_ALLOWED_USERS')
    return f'telegram:{private_chat(home, allowed_users)}'


def private_chat(home, allowed_users):
    if not re.fullmatch(r'[1-9][0-9]{4,15}', home):
        raise ValueError('Set the Hermes Telegram home to your private numeric chat ID before enabling delivery.')
    allowed_ids = [entry.strip() for entry in allowed_users.split(',')]
    if home not in allowed_ids:
        raise ValueError('Add the Hermes Telegram home ID explicitly to TELEGRAM_ALLOWED_USERS before enabling delivery.')
    return home


def safe_text(text, limit):
    if not isinstance(text, str):
        raise ValueError('Telegram text must be a string.')
    # Never let a listing or an agent result introduce a Hermes attachment directive.
    text = re.sub(r'(?i)media:', 'MEDIA :', text)
    text = text.replace('[[audio_as_voice]]', '').replace('[[as_document]]', '')
    return text.strip()[:limit]


def send(hermes, target, body):
    result = subprocess.run(
        [hermes, 'send', '--json', '--to', target, '--file', '-'],
        input=body, capture_output=True, text=True, encoding='utf-8', timeout=70, check=False,
    )
    try:
        receipt = json.loads(result.stdout)
    except json.JSONDecodeError:
        receipt = {}
    if not isinstance(receipt, dict):
        receipt = {}
    if result.returncode or not receipt.get('success') or receipt.get('skipped') or receipt.get('warnings') or not receipt.get('message_id'):
        # Hermes receipts and adapter errors can contain the destination or credentials.
        raise ValueError('Hermes did not confirm Telegram delivery. Check the private bot and its gateway logs.')


def native_pdf_command(hermes):
    result = subprocess.run(
        [hermes, '--print-runtime-command'], capture_output=True, text=True, encoding='utf-8',
        timeout=12, check=False,
    )
    try:
        command = json.loads(result.stdout)
    except json.JSONDecodeError:
        command = None
    entrypoint = "runpy.run_module('hermes_cli.main', run_name='__main__', alter_sys=True)"
    if (result.returncode or not isinstance(command, list) or len(command) != 4
            or command[1:3] != ['-I', '-c'] or not isinstance(command[3], str)
            or not command[3].endswith(entrypoint)):
        raise ValueError('The installed Hermes launcher cannot start its native Telegram runtime.')
    # Keep the install's interpreter and dependency bootstrap. Dispatch to the
    # local helper instead of invoking the CLI's short-timeout standalone send.
    bootstrap = command[3][:-len(entrypoint)]
    native_entry = "path = sys.argv.pop(1); sys.argv[0] = path; runpy.run_path(path, run_name='__main__')"
    return [command[0], '-I', '-c', bootstrap + native_entry, str(Path(__file__).resolve()), '--native-pdf']


def document_cache(hermes):
    result = subprocess.run(
        [hermes, 'config', 'path'], capture_output=True, text=True, encoding='utf-8',
        timeout=12, check=False,
    )
    path = Path(result.stdout.strip())
    if result.returncode or not path.is_absolute() or not path.is_file():
        raise ValueError('The Hermes configuration location is unavailable.')
    cache = path.resolve().parent / 'cache' / 'documents'
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    return cache


async def native_pdf_send(request):
    from gateway.config import Platform, load_gateway_config
    from gateway.platforms.base import resolve_proxy_url, validate_media_delivery_path
    from hermes_cli.send_cmd import _load_hermes_env
    from hermes_constants import get_hermes_home
    from plugins.platforms.telegram.telegram_ids import normalize_telegram_chat_id
    from telegram import Bot
    from telegram.request import HTTPXRequest

    _load_hermes_env()
    chat = private_chat(os.environ.get('TELEGRAM_HOME_CHANNEL', ''), os.environ.get('TELEGRAM_ALLOWED_USERS', ''))
    if chat != request.get('chat_id'):
        raise ValueError('The PDF recipient is not the Hermes private destination.')
    cache = (get_hermes_home() / 'cache' / 'documents').resolve(strict=True)
    attachment = Path(request['path']).resolve(strict=True)
    if (attachment.suffix.lower() != '.pdf' or not attachment.is_relative_to(cache)
            or validate_media_delivery_path(str(attachment)) != str(attachment)):
        raise ValueError('The PDF is outside the Hermes document cache.')
    platform = load_gateway_config().platforms.get(Platform.TELEGRAM)
    if not platform or not platform.enabled or not platform.token:
        raise ValueError('The Hermes Telegram bot is unavailable.')
    proxy = resolve_proxy_url('TELEGRAM_PROXY', target_hosts=['api.telegram.org'])
    # WSL's interface can advertise 1500 while Telegram is reachable at a
    # smaller path MTU. Clamp only this direct upload socket's TCP segments.
    # A configured proxy owns the upstream path and should keep its defaults.
    options = [(socket.IPPROTO_TCP, socket.TCP_MAXSEG, 1200)] if not proxy and hasattr(socket, 'TCP_MAXSEG') else None
    transport = HTTPXRequest(
        proxy=proxy, connect_timeout=10, pool_timeout=8,
        read_timeout=60, write_timeout=60, media_write_timeout=60,
        socket_options=options,
    )
    try:
        bot = Bot(token=platform.token, request=transport)
        with attachment.open('rb') as stream:
            if stream.read(5) != b'%PDF-':
                raise ValueError('The staged document is not a PDF.')
            stream.seek(0)
            message = await bot.send_document(
                chat_id=normalize_telegram_chat_id(chat),
                document=stream, caption=request.get('caption') or None,
            )
        if not message.message_id or not getattr(message.document, 'file_id', None):
            raise ValueError('Telegram did not return a document receipt.')
        return {'success': True, 'media_delivered': True, 'message_id': str(message.message_id)}
    finally:
        await transport.shutdown()


def run_native_pdf():
    import asyncio
    try:
        request = json.load(sys.stdin)
        receipt = asyncio.run(native_pdf_send(request))
    except Exception as error:
        # A PTB exception or response can contain the chat ID, path or token.
        # Only expose the error's categorical type to the parent process.
        receipt = {'success': False, 'error_type': type(error).__name__}
        print(json.dumps(receipt))
        return 1
    print(json.dumps(receipt))
    return 0


def send_pdf(hermes, target, path, caption):
    source = Path(path).resolve(strict=True)
    if source.suffix.lower() != '.pdf' or not source.is_file():
        raise ValueError('Telegram attachment must be a PDF file.')
    with source.open('rb') as stream:
        if stream.read(5) != b'%PDF-':
            raise ValueError('Telegram attachment does not have a valid PDF header.')
    # Stage one private document under Hermes' own allowed media directory.
    with tempfile.TemporaryDirectory(prefix='career-ops-', dir=document_cache(hermes)) as temp:
        name = re.sub(r'[^a-zA-Z0-9_-]', '-', source.stem).strip('-_')[:100].strip('-_') or 'Tailored-CV'
        attachment = Path(temp) / f'{name}.pdf'
        shutil.copyfile(source, attachment)
        result = subprocess.run(
            native_pdf_command(hermes),
            input=json.dumps({'chat_id': target.split(':', 1)[1], 'path': str(attachment), 'caption': caption}),
            capture_output=True, text=True, encoding='utf-8', timeout=95, check=False,
        )
        try:
            receipt = json.loads(result.stdout)
        except json.JSONDecodeError:
            receipt = None
        if (result.returncode or not isinstance(receipt, dict) or not receipt.get('success')
                or not receipt.get('media_delivered') or not receipt.get('message_id')):
            if isinstance(receipt, dict) and receipt.get('error_type') in {'TimedOut', 'TimeoutError'}:
                raise ValueError('Telegram document upload timed out. Delivery may be uncertain.')
            raise ValueError('Hermes did not confirm Telegram PDF delivery. Check the private bot and its gateway logs.')


def main():
    try:
        hermes = sys.argv[1]
        request = json.load(sys.stdin)
        target = private_target(hermes)
        operation = request.get('operation')
        if operation == 'check':
            return 0
        if operation == 'text':
            body = safe_text(request.get('text'), 1800)
            if not body:
                raise ValueError('Telegram message is empty.')
            send(hermes, target, body)
        elif operation == 'pdf':
            send_pdf(hermes, target, request.get('path'), safe_text(request.get('text'), 430))
        else:
            raise ValueError('Unknown Hermes Telegram operation.')
    except subprocess.TimeoutExpired:
        print('Hermes Telegram timed out. Delivery may be uncertain.', file=sys.stderr)
        return 1
    except (ValueError, OSError, TypeError) as error:
        # Do not print filesystem paths or raw subprocess output in scheduler logs.
        detail = str(error) if type(error) is ValueError else 'Hermes Telegram helper could not access a required file or command.'
        print(detail, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(run_native_pdf() if sys.argv[1:] == ['--native-pdf'] else main())
