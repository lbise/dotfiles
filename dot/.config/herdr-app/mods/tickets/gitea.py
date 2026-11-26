"""Gitea for the Tickets mod: a ticket's PRs and their buildbot runs, as JSON.

The mod sends this file to the machine with `python3 -c`, like redmine.py, so it
must stand alone and use the standard library only. Read-only.

  prs <ticket id> <repos json>
      PRs in those repos (e.g. ["andromeda/rom", "andromeda/apps"]) whose head branch
      starts with `<id>-`: [{repo, number, title, url, state (open|closed|merged), head,
      updated, comments, runs: [{ok, at, builder, result, build, url}]}]

Buildbot writes its runs into the PR description, between `<!-- buildbot-builds -->`
markers, one line each:
  - ✅ 2026-11-25 18:30 · to4-dmtx_reg_ub3 · success · [#145](https://buildbot.../builds/145)

Credential: GITEA_TOKEN from the environment, else from the developer's Vault agent
folder (user_secrets/<user>/agent/credentials), as redmine.py does.
"""

import getpass
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

GITEA_URL = os.getenv('GITEA_URL', 'https://ch03git.phonak.com').rstrip('/')
VAULT_ADDR = os.getenv('VAULT_ADDR', 'https://ch03rdteam.phonak.com').rstrip('/')
MAIN_TOKEN_PATH = Path.home() / '.vault-token'
AGENT_TOKEN_PATH = Path.home() / '.vault-token-agent'
USER = getpass.getuser()
LOGIN_HINT = 'connect to this machine once from VS Code (vault_ssh), or run `c login` there'
PAGE = 50
# shortcut: only the 200 most recently updated PRs per repo (~2 months of andromeda/rom),
# raise MAX_PAGES or search by branch if older tickets' PRs go missing.
MAX_PAGES = 4
# icon, date time, builder, result, then maybe a commit, then the build: [#145](url) or #145.
RUN = re.compile(r'^\s*(?:[-*]\s+)?(\S+)\s+(\d{4}-\d\d-\d\d \d\d:\d\d)\s+·\s+(\S+)\s+·\s+(\w+)\s+·'
                 r'(?:\s+`[0-9a-f]+`\s+·)?\s+(?:\[#(\d+)\]\(([^)\s]+)\)|#(\d+))')
OK = {'✅': True, '❌': False}


class Failure(Exception):
    """A message that never contains a credential or token."""

    def __init__(self, message, status=0):
        super().__init__(message)
        self.status = status


def get_json(url, headers, payload=None):
    data = None if payload is None else json.dumps(payload).encode()
    if data is not None:
        headers = {**headers, 'Content-Type': 'application/json'}
    request = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        error.close()
        raise Failure(f'HTTP {error.code}', error.code) from None
    except OSError:
        raise Failure(f'cannot reach {urllib.parse.urlsplit(url).netloc}') from None
    except ValueError:
        raise Failure('unexpected response') from None


def read_token(path):
    try:
        return path.read_text().strip()
    except OSError:
        return ''


def new_agent_token():
    """An agent token made from ~/.vault-token and saved; '' when that is not possible."""
    main = read_token(MAIN_TOKEN_PATH)
    if not main:
        return ''
    try:
        token = get_json(f'{VAULT_ADDR}/v1/auth/token/create/agent', {'X-Vault-Token': main}, {})['auth']['client_token']
    except (Failure, KeyError, TypeError):
        return ''
    # A symlink is followed: in WSL, ~/.vault-token-agent points to the Windows one.
    path = AGENT_TOKEN_PATH.resolve()
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f'{path.name}.')
    try:
        with os.fdopen(fd, 'w') as file:
            file.write(token)
        os.replace(tmp, path)
    except BaseException:
        os.unlink(tmp)
        raise
    return token


def api_token():
    key = os.getenv('GITEA_TOKEN')
    if key:
        return key
    token = read_token(AGENT_TOKEN_PATH) or new_agent_token()
    if not token:
        raise Failure(f'no Vault agent token: {LOGIN_HINT}')
    url = f'{VAULT_ADDR}/v1/user_secrets/data/{USER}/agent/credentials'
    try:
        try:
            body = get_json(url, {'X-Vault-Token': token})
        except Failure as error:
            fresh = new_agent_token() if error.status == 403 else ''
            if not fresh:
                raise
            body = get_json(url, {'X-Vault-Token': fresh})
    except Failure as error:
        if error.status == 403:
            raise Failure(f'Vault agent token expired or not allowed: {LOGIN_HINT}') from None
        if error.status == 404:
            raise Failure(f'nothing stored at user_secrets/{USER}/agent/credentials') from None
        raise Failure(f'Vault: {error.args[0]}') from None
    try:
        key = body['data']['data'].get('GITEA_TOKEN')
    except (KeyError, TypeError, AttributeError):
        raise Failure('unexpected response from Vault') from None
    if not isinstance(key, str) or not key.strip():
        raise Failure(f'no field GITEA_TOKEN in user_secrets/{USER}/agent/credentials')
    return key.strip()


def runs(text):
    """Buildbot result lines in a text, the last one per (builder, build), oldest first."""
    found = {}
    for line in (text or '').splitlines():
        m = RUN.match(line)
        if m:
            icon, at, builder, result, build, url, plain = m.groups()
            run = {'ok': OK.get(icon), 'at': at, 'builder': builder, 'result': result, 'build': int(build or plain)}
            if url:
                run['url'] = url
            found[(builder, run['build'])] = run
    return sorted(found.values(), key=lambda r: r['at'])


def prs(ticket, repos):
    headers = {'Authorization': f'token {api_token()}'}
    found = []
    for repo in repos:
        for page in range(1, MAX_PAGES + 1):
            url = f'{GITEA_URL}/api/v1/repos/{repo}/pulls?state=all&sort=recentupdate&limit={PAGE}&page={page}'
            try:
                batch = get_json(url, headers)
            except Failure as error:
                if error.status == 401:
                    raise Failure('Gitea refused the token') from None
                # A checkout with no Gitea repo of that name (andromeda/tx, ...) has no PRs to find.
                if error.status == 404:
                    break
                raise Failure(f'Gitea {repo}: {error.args[0]}') from None
            for pr in batch:
                # Once the branch is deleted (merged), ref is refs/pull/N/head; the label keeps
                # the branch, as owner:branch for a fork.
                head = (pr['head'].get('label') or pr['head']['ref']).split(':')[-1]
                if head.startswith(f'{ticket}-'):
                    found.append({'repo': repo, 'number': pr['number'], 'title': pr['title'], 'url': pr['html_url'],
                                  'state': 'merged' if pr.get('merged') else pr['state'], 'head': head,
                                  'updated': pr['updated_at'], 'comments': pr.get('comments', 0),
                                  'runs': runs(pr.get('body'))})
            if len(batch) < PAGE:
                break
    return found


def main(args):
    repos = None
    if len(args) == 3 and args[0] == 'prs' and args[1].isdigit():
        try:
            repos = json.loads(args[2])
        except ValueError:
            pass
    if not isinstance(repos, list) or not all(isinstance(r, str) and re.fullmatch(r'[\w.-]+/[\w.-]+', r) for r in repos):
        raise Failure('usage: prs <ticket id> <repos json, e.g. ["andromeda/rom"]>')
    print(json.dumps(prs(args[1], repos)))


if __name__ == '__main__':
    try:
        main(sys.argv[1:])
    except Failure as error:
        sys.exit(f'Error: {error}')
