#!/usr/bin/env python3
"""Manage only this checkout's optional Ireland events digest."""

import json
import re
import subprocess
import sys
from pathlib import Path


JOB_NAME = 'career-ops-ireland-events'
SCHEDULE = '30 8 * * *'


def command(hermes, *args):
    return subprocess.run([hermes, *args], check=True, capture_output=True, text=True, timeout=25)


def get_target(hermes):
    result = command(hermes, 'config', 'get', 'TELEGRAM_HOME_CHANNEL')
    home = result.stdout.strip()
    if not re.fullmatch(r'[1-9][0-9]{4,15}', home):
        raise ValueError('Set Hermes Telegram home to your private numeric chat ID before enabling events.')
    return f'telegram:{home}'


def events_directory(root):
    return root / 'private' / 'events'


def get_job(hermes, root, marker):
    config = command(hermes, 'config', 'path').stdout.strip()
    store = Path(config).expanduser().resolve().parent / 'cron' / 'jobs.json'
    try:
        jobs = json.loads(store.read_text(encoding='utf-8'))['jobs']
    except FileNotFoundError:
        return None
    matches = [job for job in jobs if str(job.get('name', '')).casefold() == JOB_NAME]
    if len(matches) > 1:
        raise ValueError(f'Multiple jobs named {JOB_NAME} exist. Inspect Hermes cron before proceeding.')
    if not matches:
        return None
    job = matches[0]
    owned_workdirs = (str(events_directory(root)), str(root))
    if (job.get('workdir') not in owned_workdirs or job.get('no_agent') or job.get('script')
            or not str(job.get('prompt', '')).startswith(marker)):
        raise ValueError(f'The job {JOB_NAME} belongs to a different task or checkout.')
    return job


def install(hermes, root, marker, job):
    prompt = marker + (root / 'config' / 'events-task.md').read_text(encoding='utf-8')
    target = get_target(hermes)
    workdir = events_directory(root)
    (workdir / 'inbox').mkdir(mode=0o700, parents=True, exist_ok=True)
    options = ('--deliver', target, '--failure-deliver', 'local', '--workdir', str(workdir))
    if job is None:
        command(hermes, 'cron', 'create', SCHEDULE, prompt, '--name', JOB_NAME, *options, '--paused',
                '--paused-reason', 'Review the event sources and test the private destination before starting.')
        print(f'Installed {JOB_NAME} paused. Use start to enable the schedule, then run to try it immediately.')
        return
    command(hermes, 'cron', 'edit', job['id'], '--schedule', SCHEDULE, '--prompt', prompt, *options)
    print(f'Refreshed {JOB_NAME}. Its enabled state was preserved.')


def main():
    request = json.load(sys.stdin)
    action = request['action']
    hermes = request['hermes']
    root = Path.cwd().resolve()
    marker = f'Career Ops Ireland events task owned by {root}\n\n'
    job = get_job(hermes, root, marker)
    if action == 'install':
        install(hermes, root, marker, job)
        return
    if action == 'status':
        if job is None:
            print(f'{JOB_NAME} is not installed.')
        else:
            fields = ('name', 'enabled', 'schedule_display', 'next_run_at', 'last_run_at', 'last_status')
            status = {key: job.get(key) for key in fields}
            status['delivery_issue'] = bool(job.get('last_delivery_error') or job.get('last_delivery_unverified'))
            print(json.dumps(status, indent=2))
        return
    if job is None:
        if action == 'uninstall':
            print(f'{JOB_NAME} is already absent.')
            return
        raise ValueError(f'Install {JOB_NAME} first.')
    if action == 'run' and not job.get('enabled'):
        raise ValueError('The events job is paused. Run .\\scripts\\events.ps1 start, then try run again.')
    if action in ('start', 'run') and job.get('workdir') != str(events_directory(root)):
        raise ValueError('Re-run install to apply the dedicated event working directory before starting this job.')
    if action in ('start', 'run') and job.get('deliver') != get_target(hermes):
        raise ValueError('Private Hermes Telegram home changed. Re-run install before starting this job.')
    if action == 'run':
        # Hermes prints the workflow and model diagnostics while a manual run is active.
        subprocess.run([hermes, 'cron', 'run', job['id']], check=True)
        return
    operations = {'start': 'resume', 'stop': 'pause', 'uninstall': 'remove'}
    command(hermes, 'cron', operations[action], job['id'])
    print(f'{JOB_NAME}: {action} succeeded.')


if __name__ == '__main__':
    try:
        main()
    except (KeyError, OSError, ValueError, subprocess.SubprocessError) as error:
        detail = str(error) if type(error) is ValueError else 'Check the Hermes cron installation and configuration.'
        print(f'Events schedule command failed. {detail}', file=sys.stderr)
        sys.exit(1)
