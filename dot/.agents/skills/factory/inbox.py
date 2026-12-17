"""Operator questions and receipts. The controller owns the lock and all lifecycle changes."""
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import subprocess
import sys
from uuid import uuid4


def require(ok, reason):
    if not ok:
        raise SystemExit(reason)


def identifier(value):
    return isinstance(value, str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]*', value)


def text(value, limit=4096):
    return (isinstance(value, str) and value.strip() and '\0' not in value
            and len(value.encode('utf-8')) <= limit)


def read_object():
    def unique(pairs):
        obj = dict(pairs)
        require(len(obj) == len(pairs), 'Duplicate field')
        return obj

    raw = sys.stdin.buffer.read(32769)
    require(len(raw) <= 32768, 'Request too large')
    obj = json.loads(raw.decode('utf-8'), object_pairs_hook=unique)
    require(isinstance(obj, dict), 'Expected one JSON object')
    return obj


def progress(ticket, kind, summary):
    require(kind in ('working', 'waiting', 'building', 'testing', 'reviewing', 'verifying',
                     'reported', 'unknown') and text(summary), 'Invalid progress')
    ticket.update(summary=summary, activity=dict(kind=kind, label=kind.capitalize(),
                  observedAt=datetime.now(timezone.utc).isoformat()))


def question(data):
    kind = data.get('kind')
    require(text(data.get('reason')) and text(data.get('next')), 'Need reason and next')
    allowed = {'kind', 'reason', 'next'}
    if kind == 'evidence' or (kind == 'choice' and 'instructions' in data):
        allowed.add('instructions')
        require(text(data.get('instructions')), 'Need instructions')
    if kind == 'waiting':
        allowed.add('relatedTicket')
        require('relatedTicket' not in data or identifier(data['relatedTicket']), 'Invalid dependency')
    elif kind == 'choice':
        allowed.update(('options', 'recommended'))
        options = data.get('options')
        require(isinstance(options, list) and 2 <= len(options) <= 6, 'Need 2-6 options')
        ids = set()
        for opt in options:
            require(isinstance(opt, dict) and opt.keys() == {'id', 'label'} and identifier(opt['id'])
                    and opt['id'] not in ids and text(opt['label']), 'Invalid option')
            ids.add(opt['id'])
        require('recommended' not in data or data['recommended'] in ids, 'Invalid recommendation')
    else:
        require(kind in ('evidence', 'confirmation'), 'Invalid attention kind')
    require(data.keys() <= allowed, 'Unexpected field')
    return data


def publish(state, key, ticket, data):
    q = question(data)
    head = revision = None
    if ticket['stage'] == 'postmerge':
        require(q['kind'] != 'confirmation', 'Already merged')
        revision = ticket['merged_sha']
    elif q['kind'] != 'waiting':
        tree = Path('.factory/trees') / key
        head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=tree, text=True).strip()
        require(not ticket.get('tip') or ticket['tip'] == head, 'Ticket revision changed')
        revision = head if head != ticket['base'] else None
        if q['kind'] == 'confirmation':
            require(ticket['stage'] == 'reviewed' and ticket.get('policy', 'manual') == 'manual'
                    and revision and revision == ticket.get('tip'), 'Need manual reviewed commit')
    if q['kind'] != 'waiting':
        q['requestId'] = uuid4().hex
    entry = dict(owner=state['owner'], runId=state['runId'], ticket=key, stage=ticket['stage'],
                 head=head, revision=revision, question=q)
    state.setdefault('inbox', {})[key] = entry
    require(current(state, key), 'Stale request')


def current(state, key):
    entry = state.get('inbox', {}).get(key)
    ticket = state['tickets'].get(key)
    if not (entry and ticket and identifier(key) and identifier(state.get('runId'))
            and (entry['owner'], entry['runId'], entry['ticket'], entry['stage']) ==
                (state['owner'], state['runId'], key, ticket['stage'])):
        return False
    if entry['question']['kind'] == 'waiting':
        return True
    if entry['question']['kind'] == 'confirmation' and not (
            ticket['stage'] == 'reviewed' and ticket.get('policy', 'manual') == 'manual'
            and ticket.get('tip') == entry['revision'] == entry['head']):
        return False
    if ticket['stage'] == 'postmerge':
        # The Pilot tree may be gone, and its tip isn't necessarily the integrated commit.
        return (ticket['merged_sha'] == entry['revision'] and subprocess.run(
            ['git', 'merge-base', '--is-ancestor', entry['revision'], 'refs/heads/' + state['branch']],
            stderr=subprocess.DEVNULL).returncode == 0)
    tree = Path('.factory/trees') / key

    def git(*args):
        return subprocess.check_output(['git', '--no-optional-locks', '-c', 'core.fsmonitor=false', *args],
                                       cwd=tree, text=True, stderr=subprocess.DEVNULL)

    try:
        info = git('rev-parse', '--show-toplevel', 'HEAD', '--abbrev-ref', 'HEAD')
        return (info.splitlines() == [str(tree.absolute()), entry['head'], 'factory/' + key]
                and not git('status', '--porcelain'))
    except (OSError, subprocess.CalledProcessError):
        return False


def display(state, key):
    entry = state.get('inbox', {}).get(key)
    if not entry or not identifier(state.get('runId')):
        return None, None
    reply = entry.get('reply', {})
    finished = reply.get('state') in ('resolved', 'rejected')
    if not finished and not current(state, key):
        return None, None
    q = entry['question']
    data = {k: q[k] for k in ('kind', 'reason', 'next', 'requestId', 'relatedTicket',
                              'recommended', 'instructions') if k in q}
    if 'options' in q:
        data['options'] = [dict(id=o['id'], label=o['label']) for o in q['options']]
    if reply:
        data['reply'] = {k: reply[k] for k in ('state', 'option', 'message') if k in reply}
    return data, entry['revision']


def submit(state, data):
    key = data.get('ticket')
    require(identifier(key) and data.get('runId') == state.get('runId') and current(state, key),
            'Unknown or stale request')
    entry = state['inbox'][key]
    q = entry['question']
    require(q.get('requestId') and data.get('requestId') == q['requestId'], 'Request replaced')
    answer = {k: v for k, v in data.items() if k not in ('runId', 'ticket', 'requestId')}
    if q['kind'] == 'choice':
        valid = answer.keys() == {'option'} and any(answer['option'] == o['id'] for o in q['options'])
    elif q['kind'] == 'evidence':
        valid = answer.keys() == {'note'} and text(answer['note'])
    else:
        valid = (q['kind'] == 'confirmation' and answer.keys() == {'requestConfirmation'}
                 and answer['requestConfirmation'] is True)
    require(valid, 'Invalid answer')
    fresh = 'answer' not in entry
    if fresh:
        entry.update(answer=answer, reply=dict(state='queued'))
        if 'option' in answer:
            entry['reply']['option'] = answer['option']
    else:
        require(entry['answer'] == answer, 'Already answered')
    return dict(requestId=q['requestId'], state=entry['reply']['state']), fresh


def pending(state):
    return [entry for key, entry in state.get('inbox', {}).items()
            if entry.get('reply', {}).get('state') in ('queued', 'received') and current(state, key)]


def handle(state, command, request_id, *args):
    entry = next((e for e in pending(state) if e['question']['requestId'] == request_id), None)
    require(entry, 'No current pending reply')
    reply = entry['reply']
    if command == 'ack':
        require(not args and reply['state'] == 'queued', 'Already received or unexpected arguments')
        reply['state'] = 'received'
    else:
        require(reply['state'] == 'received' and len(args) == 2 and args[0] in ('resolved', 'rejected')
                and text(args[1]), 'Need received reply, outcome and explanation')
        reply.update(state=args[0], message=args[1])
    return entry
