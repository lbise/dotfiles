#!/usr/bin/env python3
"""Ubuntu integration check. No live Rex, SSH agent or user manager needed."""
import json
from pathlib import Path
import signal
import subprocess as sp
import tempfile
import time
from contextlib import ExitStack

ROOT = Path(__file__).resolve().parents[2]


def eventually(check):
    for _ in range(100):
        if check():
            return
        time.sleep(0.05)
    raise AssertionError(f"timed out waiting for {check.__name__}")


def test_rex():
    with ExitStack() as stack:
        home = Path(stack.enter_context(tempfile.TemporaryDirectory(dir='/tmp')))
        env = dict(HOME=str(home), XDG_RUNTIME_DIR=str(home), SHELL='/bin/sh',
                   PATH=f'{home}:/usr/bin:/bin', USER='leo', HOST='leo-srv',
                   SOCKLINK_DIR=str(home / 'socklink'))

        def run(*args, **extra):
            return sp.check_output(args, env=env | extra, cwd=home, text=True).strip()

        def start(*args, **extra):
            p = sp.Popen(args, env=env | extra, cwd=home, stdout=sp.DEVNULL)

            def stop():
                if p.poll() is None:
                    p.terminate()
                    p.wait(timeout=5)
            stack.callback(stop)
            return p

        def script(name, body):
            path = home / name
            path.write_text('#!/bin/sh\n' + body + '\n')
            path.chmod(0o700)
            return str(path)

        script('hostname', 'echo "$HOST"')
        units = home / '.config/systemd/user'
        agent = units / 'leo-ssh-agent.service'
        install = ROOT / 'install/symlinks.sh'
        rex_conf = units / 'rex.service.d/ssh-agent.conf'
        gpg_conf = units / 'gpg-agent-ssh.socket.d/ssh-agent.conf'

        def ssh_config(*options):
            # ssh expands ~ from passwd, not HOME. Redirect includes into the fixture.
            config = (home / '.ssh/config').read_text().replace('~/', f'{home}/')
            (home / 'config').write_text(config)
            return run('ssh', '-TG', '-F', 'config', *options, 'example.invalid').splitlines()

        run(install, HOST='other')
        assert not any(path.exists() for path in (agent, rex_conf, gpg_conf))
        assert {'addkeystoagent true', 'forwardagent yes'} <= set(ssh_config())
        run(install)
        assert {'addkeystoagent false', 'forwardagent no'} <= set(ssh_config())
        assert 'forwardagent yes' in ssh_config('-A')
        (home / '.ssh/config.local').write_text('Host example.invalid\n  ForwardAgent yes\n')
        assert 'forwardagent yes' in ssh_config()
        run('systemd-analyze', '--user', '--generators=no', 'verify', agent.name,
            'rex.service', 'gpg-agent-ssh.socket')
        assert {'ExecStartPost=', 'ExecStopPre='} <= set(gpg_conf.read_text().splitlines())
        assert {'Wants=' + agent.name, 'After=' + agent.name} <= set(rex_conf.read_text().splitlines())
        generated = run('/usr/lib/systemd/user-environment-generators/30-systemd-environment-d-generator')
        local = dict(line.split('=', 1) for line in generated.splitlines())['SSH_AUTH_SOCK']
        assert local == str(home / 'ssh-agent.socket')
        assert 'Environment=SSH_AUTH_SOCK=%t/ssh-agent.socket' in rex_conf.read_text().splitlines()

        # Run the zsh plugin selection and socket hooks, not personal tools or plugins.
        rc = (home / '.zshrc').read_text().split('# Work specific')[0]
        (home / 'startup').write_text(rc)
        (home / '.oh-my-zsh').mkdir()
        (home / '.oh-my-zsh/oh-my-zsh.sh').write_text('(( ! $plugins[(I)ssh-agent] )) || exit 1\n')
        (home / '.aliases').unlink()
        (home / '.aliases').touch()
        script('ssh-add', 'touch "$HOME/unexpected-add"; exit 1')
        for key in ('server', 'client'):
            run('ssh-keygen', '-q', '-t', 'ed25519', '-N', 'fixture', '-f', key)

        def unlock(sock, key):
            run('/usr/bin/ssh-add', '-q', key, SSH_AUTH_SOCK=sock, SSH_ASKPASS_REQUIRE='force',
                SSH_ASKPASS=script('askpass', 'echo fixture'))
            return (home / f'{key}.pub').read_text().strip()

        def identity(sock):
            p = sp.run(['/usr/bin/ssh-add', '-L'], env=env | {'SSH_AUTH_SOCK': sock},
                       text=True, capture_output=True, timeout=2)
            return p.stdout.strip() if p.returncode in (0, 1) else None

        # Keep fixture agents in the foreground so cleanup owns their exact PIDs.
        command = next(line.removeprefix('ExecStart=') for line in agent.read_text().splitlines()
                       if line.startswith('ExecStart=')).replace('%t', str(home)).split()
        start(*command, '-D')
        client = str(home / 'client.sock')
        start('ssh-agent', '-D', '-a', client)
        eventually(lambda: Path(local).is_socket() and Path(client).is_socket())
        server_key = unlock(local, 'server')
        assert identity(local) == server_key  # headless

        api = 'unix://' + str(home / 'api')
        rex = ['rex', '--autostart=false', '-S', api]
        start('rex', 'server', 'run', '--restore=false', '--listen', api,
              '--state-dir', home / 'state', '--log-level', 'error', SSH_AUTH_SOCK=local)
        eventually(lambda: (home / 'api').is_socket())
        shell = ['--shell=none', '--', 'zsh', '-fic',
                 'source ./startup || exit 1; print -r -- "$SSH_AUTH_SOCK" > "$1"; read -r', 'test']
        session = json.loads(run(*rex, 'new', '--json', *shell, 'one'))['session_id']

        def pane(name):
            if name != 'one':
                run(*rex, 'run', '-s', session, *shell, name)
            path = home / name
            eventually(lambda: path.exists() and path.stat().st_size)
            sock = path.read_text().strip()
            assert sock.startswith(f'{home}/rex/agent/')
            return sock

        panes = [pane('one'), pane('two')]
        assert len(set(panes)) == 2 and all(identity(s) == server_key for s in panes)
        forward = start(*rex, 'forward', 'ssh-agent', '-s', session, '--agent', client)
        empty = 'The agent has no identities.'
        eventually(lambda: all(identity(s) == empty for s in panes))
        panes.append(pane('empty'))
        assert identity(panes[-1]) == identity(client) == empty
        client_key = unlock(client, 'client')
        panes.append(pane('loaded'))
        eventually(lambda: all(identity(s) == client_key for s in panes))
        forward.send_signal(signal.SIGINT)
        assert forward.wait(timeout=5) == 0
        eventually(lambda: all(identity(s) == server_key for s in panes))
        assert not (home / 'unexpected-add').exists()


if __name__ == '__main__':
    test_rex()
    print('PASS: Rex SSH agent')
