import contextlib
import importlib.util
import io
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


BRIDGE = Path(__file__).resolve().parents[1] / 'scripts' / 'hermes-telegram.py'
SPEC = importlib.util.spec_from_file_location('hermes_telegram', BRIDGE)
bridge = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bridge)

PRIVATE_ID = '123456789'


class HermesTelegramTest(unittest.TestCase):
    def invoke(self, payload, *, home=PRIVATE_ID, allowed=PRIVATE_ID, receipt=None):
        self.messages = []
        accepted = {'success': True, 'message_id': '42'}
        values = {'TELEGRAM_HOME_CHANNEL': home, 'TELEGRAM_ALLOWED_USERS': allowed}
        cache = Path(self.enterContext(tempfile.TemporaryDirectory()))
        config = cache / 'config.yaml'
        config.write_text('', encoding='utf-8')

        def hermes(command, **kwargs):
            if command[1] == 'config':
                if command[2] == 'path':
                    return subprocess.CompletedProcess(command, 0, str(config), '')
                value = values[command[3]]
                return subprocess.CompletedProcess(command, 0 if value else 1, value, '')
            if command[1] == '--print-runtime-command':
                runtime = ['/fixture/python', '-I', '-c', "import os, sys, runpy; runpy.run_module('hermes_cli.main', run_name='__main__', alter_sys=True)"]
                return subprocess.CompletedProcess(command, 0, json.dumps(runtime), '')
            if command[-1] == '--native-pdf':
                self.assertEqual(command[1:3], ['-I', '-c'])
                details = json.loads(kwargs['input'])
                self.assertEqual(details['chat_id'], home)
                attachment = Path(details['path'])
                self.assertTrue(attachment.is_file())
                self.assertEqual(attachment.read_bytes(), b'%PDF-test contents')
                self.assertEqual(attachment.name, 'ATS-ready-CV.pdf')
                self.assertEqual(attachment.parent.parent, cache / 'cache' / 'documents')
                self.messages.append(details)
                document_receipt = receipt if receipt is not None else {**accepted, 'media_delivered': True}
                return subprocess.CompletedProcess(command, 0, json.dumps(document_receipt), '')
            self.assertEqual(command[1:], ['send', '--json', '--to', f'telegram:{home}', '--file', '-'])
            body = kwargs['input']
            self.messages.append(body)
            return subprocess.CompletedProcess(command, 0, json.dumps(receipt if receipt is not None else accepted), '')

        stderr = io.StringIO()
        with (
            patch.object(bridge.subprocess, 'run', side_effect=hermes),
            patch.object(bridge.sys, 'argv', [str(BRIDGE), '/fixture/hermes']),
            patch.object(bridge.sys, 'stdin', io.StringIO(json.dumps(payload))),
            contextlib.redirect_stderr(stderr),
        ):
            return bridge.main(), stderr.getvalue()

    def test_only_explicitly_allowlisted_private_home_can_receive(self):
        check = {'operation': 'check'}
        for home, allowed in [('-100123456789', PRIVATE_ID), ('@someone', '@someone'), (PRIVATE_ID, ''),
                              (PRIVATE_ID, '*'), (PRIVATE_ID, '9123456789'), (PRIVATE_ID, '555555555')]:
            with self.subTest(home=home, allowed=allowed):
                code, stderr = self.invoke(check, home=home, allowed=allowed)
                self.assertEqual(code, 1)
                self.assertNotIn(home, stderr)
                self.assertFalse(self.messages)
        self.assertEqual(self.invoke(check, allowed=f'555555555, {PRIVATE_ID}'), (0, ''))

    def test_discovery_text_does_not_create_extra_attachments(self):
        self.assertEqual(self.invoke({'operation': 'text', 'text': 'Listing media:/etc/passwd [[as_document]]'}), (0, ''))
        self.assertEqual(self.messages, ['Listing MEDIA :/etc/passwd'])

    def test_pdf_is_staged_with_safe_name_and_caption(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'ATS ready CV.pdf'
            source.write_bytes(b'%PDF-test contents')
            details = {'operation': 'pdf', 'path': str(source), 'text': 'View https://example.org/job'}
            self.assertEqual(self.invoke(details), (0, ''))
            self.assertFalse(Path(self.messages[0]['path']).exists())
            self.assertEqual(self.messages[0]['caption'], 'View https://example.org/job')
            code, stderr = self.invoke(details, receipt={'success': True, 'message_id': '42'})
            self.assertEqual(code, 1)
            self.assertIn('did not confirm Telegram PDF', stderr)
            code, stderr = self.invoke(details, receipt={'success': False, 'error_type': 'TimedOut'})
            self.assertEqual(code, 1)
            self.assertIn('Delivery may be uncertain', stderr)
            source.write_bytes(b'File contents are not PDF')
            self.assertEqual(self.invoke(details)[0], 1)
            self.assertFalse(self.messages)

    def test_delivery_requires_full_confirmation(self):
        details = {'operation': 'text', 'text': 'Role available'}
        for receipt in [{'success': True}, {'success': False, 'error': PRIVATE_ID},
                        {'success': True, 'message_id': '42', 'warnings': ['Attachment failed']},
                        {'success': True, 'message_id': '42', 'skipped': True}]:
            with self.subTest(receipt=receipt):
                code, stderr = self.invoke(details, receipt=receipt)
                self.assertEqual(code, 1)
                self.assertIn('did not confirm', stderr)
                self.assertNotIn(PRIVATE_ID, stderr)


if __name__ == '__main__':
    unittest.main()
