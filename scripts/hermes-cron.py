#!/usr/bin/env python3
"""Manage the Career Ops harness job in the existing Hermes installation."""

import json
import os
import shlex
import stat
import subprocess
import sys
import tempfile
from pathlib import Path


JOB_NAME = 'career-ops-ireland'
LAUNCHER = 'career-ops-ireland.sh'
SCHEDULE = '*/5 * * * *'
RUN_COMMAND = 'tick'


def run(hermes, *args):
    return subprocess.run([hermes, *args], check=True, text=True)


def hermes_home(hermes):
    config_path = subprocess.check_output([hermes, 'config', 'path'], text=True).strip()
    return Path(config_path).expanduser().resolve().parent


def read_job(home, root):
    try:
        store = json.loads((home / 'cron' / 'jobs.json').read_text(encoding='utf-8'))
    except FileNotFoundError:
        return None
    jobs = [job for job in store['jobs'] if job.get('name') == JOB_NAME]
    if not jobs:
        return None
    if len(jobs) != 1:
        raise ValueError(f'Multiple Hermes jobs named {JOB_NAME}; inspect them before proceeding.')
    job = jobs[0]
    if job.get('workdir') != str(root) or job.get('script') != LAUNCHER or not job.get('no_agent'):
        raise ValueError(f'The existing Hermes job {JOB_NAME} belongs to a different launcher or checkout.')
    return job


def install(hermes, home, root, request, job, launcher):
    if not (root / 'scripts' / 'run.mjs').is_file():
        raise ValueError('The Career Ops harness runner is missing from this checkout.')
    raw_node = request.get('node')
    node = (
        subprocess.check_output(['wslpath', '-a', '-u', raw_node], text=True).strip()
        if raw_node else '/usr/bin/node'
    )
    subprocess.run([node, '--version'], check=True, stdout=subprocess.DEVNULL)
    launcher.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    marker = f'# Managed by Career Ops harness at {root}\n'
    if launcher.exists() and marker not in launcher.read_text(encoding='utf-8'):
        raise ValueError(f'An unrelated Hermes script already uses {LAUNCHER}.')
    with tempfile.NamedTemporaryFile(dir=launcher.parent, mode='w', delete=False, encoding='utf-8') as stream:
        temp = Path(stream.name)
        stream.write('#!/usr/bin/env bash\n')
        stream.write(marker)
        stream.write('set -eu\n')
        stream.write(f'cd {shlex.quote(str(root))}\n')
        stream.write(f'exec {shlex.quote(node)} scripts/run.mjs {RUN_COMMAND}\n')
    try:
        temp.chmod(stat.S_IRUSR | stat.S_IWUSR | stat.S_IXUSR)
        os.replace(temp, launcher)
    finally:
        temp.unlink(missing_ok=True)
    if job is None:
        run(hermes, 'cron', 'create', SCHEDULE, '--name', JOB_NAME,
            '--no-agent', '--script', LAUNCHER, '--workdir', str(root), '--deliver', 'local',
            '--paused', '--paused-reason', 'Review local configuration before starting Career Ops.')
    else:
        print('Hermes launcher refreshed. Existing schedule state was preserved.')


def main():
    global JOB_NAME, LAUNCHER, SCHEDULE, RUN_COMMAND
    request = json.load(sys.stdin)
    if request.get('kind') == 'linkedin':
        JOB_NAME = 'career-ops-ireland-linkedin'
        LAUNCHER = 'career-ops-ireland-linkedin.sh'
        SCHEDULE = '*/30 * * * *'
        RUN_COMMAND = 'linkedin-due'
    elif request.get('kind') not in (None, 'jobs'):
        raise ValueError('Unknown Career Ops schedule kind.')
    action = request['action']
    hermes = request['hermes']
    root = Path.cwd().resolve()
    home = hermes_home(hermes)
    launcher = home / 'scripts' / LAUNCHER
    job = read_job(home, root)
    if action == 'status':
        if job is None:
            print(f'Hermes job {JOB_NAME} is not installed.')
        else:
            fields = ('name', 'enabled', 'schedule_display', 'next_run_at', 'last_run_at', 'last_status')
            print(json.dumps({key: job.get(key) for key in fields}, indent=2))
        return
    if action == 'install':
        install(hermes, home, root, request, job, launcher)
        return
    if job is None and action == 'uninstall':
        print(f'Hermes job {JOB_NAME} is already absent.')
    elif job is None:
        raise ValueError(f'Install Hermes job {JOB_NAME} first.')
    else:
        if action == 'run' and not job.get('enabled'):
            raise ValueError('The job is paused. Start it before requesting a run.')
        actions = {'start': 'resume', 'stop': 'pause', 'run': 'run', 'uninstall': 'remove'}
        run(hermes, 'cron', actions[action], job['id'])
    if action == 'uninstall' and launcher.is_file():
        marker = f'# Managed by Career Ops harness at {root}\n'
        if marker in launcher.read_text(encoding='utf-8'):
            launcher.unlink()


if __name__ == '__main__':
    try:
        main()
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f'Career Ops Hermes setup failed: {error}', file=sys.stderr)
        sys.exit(1)
