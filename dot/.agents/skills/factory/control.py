"""Local ticket slots and verified local integration for one Control session."""
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from uuid import uuid4

sys.dont_write_bytecode = True
import inbox
from inbox import require


STATE = Path('.factory/state.json')
HOOK = Path('scripts/factory-integration')
FINAL = {'merged', 'abandoned'}
FROM = {
    'pilot': {'reserved', 'review', 'blocked', 'reviewed'},
    'ready': {'pilot'},
    'review': {'ready'},
    'reviewed': {'review'},
    'followup': {'reviewed'},
    'integrate': {'reviewed'},
}


def git(*args, cwd='.'):
    return subprocess.check_output(['git', *args], cwd=cwd, text=True).strip()


def save(state):
    with tempfile.NamedTemporaryFile(mode='w', dir=STATE.parent, delete=False) as tmp:
        json.dump(state, tmp, indent=2)
        tmp.write('\n')
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, STATE)
    fd = os.open(STATE.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def allows_auto(key, *revisions):
    # No adapter, a tracker outage or an unknown answer is never permission.
    try:
        return subprocess.check_output([HOOK, 'policy', key, *revisions], text=True).strip() == 'auto'
    except (OSError, subprocess.CalledProcessError):
        return False


def clean_head(branch, cwd='.'):
    require(git('symbolic-ref', '--short', 'HEAD', cwd=cwd) == branch, 'Wrong branch')
    require(not git('status', '--porcelain', cwd=cwd), 'Dirty checkout')
    return git('rev-parse', 'HEAD', cwd=cwd)


def integrate(state, key, ticket, tip, mode, evidence):
    require(mode in {'auto', 'manual'} and evidence.strip(), 'Need approval or automatic verification evidence')
    require(mode == 'manual' or ticket.get('policy') == 'auto', 'Operator approval required')
    base = clean_head(state['branch'])
    # Latch manual before any external action. A crash, conflict, failed check
    # or revoked label must not silently retry an automatic merge on resume.
    ticket.update(policy='manual', integration_mode=mode, integration_note=evidence,
                  integration_base=base, stage='integrating')
    save(state)
    try:
        if mode == 'auto':
            require(allows_auto(key, ticket['base'], tip), 'Automatic policy no longer confirmed')
        candidate = Path(tempfile.mkdtemp(prefix='verify-', dir=STATE.parent)).absolute()
        ticket['candidate'] = str(candidate)
        save(state)
        git('worktree', 'add', '--detach', str(candidate), base)
        git('merge', '--no-edit', tip, cwd=candidate)
        tested = git('rev-parse', 'HEAD', cwd=candidate)
        git('merge-base', '--is-ancestor', tip, tested)
        try:
            subprocess.run([HOOK, 'verify', candidate], check=True, stdout=sys.stderr)
            require(git('rev-parse', 'HEAD', cwd=candidate) == tested, 'Verification changed the candidate')
        finally:
            # Never force-remove a dirty verification tree.
            git('worktree', 'remove', str(candidate))
            ticket.pop('candidate')
        if mode == 'auto':
            require(allows_auto(key, ticket['base'], tip), 'Automatic policy changed during verification')
        require(clean_head(ticket['branch'], ticket['tree']) == tip, 'Pilot changed during verification')
        require(clean_head(state['branch']) == base, 'Integration base changed; verify again')
        git('merge', '--ff-only', tested)
        require(clean_head(state['branch']) == tested, 'Check integration result before continuing')
    except (SystemExit, OSError, subprocess.CalledProcessError) as error:
        ticket.update(stage='reviewed', escalation=str(error))
        save(state)
        raise SystemExit(f'Integration stopped; manual attention required: {error}') from error
    ticket.update(stage='postmerge' if ticket.get('followup') else 'merged', merged_sha=tested, policy=mode)
    state['merged'].append(key)


def update(state, command, args):
    owner = os.environ.get('PI_SESSION_ID')
    require(owner, 'Run from a saved Pi session')
    tickets = state.get('tickets', {})
    active = [t['stage'] for t in tickets.values() if t['stage'] not in FINAL]
    if command == 'init':
        slots, total, scope, *options = args
        mode = options[0] if options else 'ticket'
        require(len(options) <= 1 and mode in {'ticket', 'manual', 'auto-only'}, 'Invalid merge mode')
        slots, total = int(slots), int(total)
        require(0 < slots <= total and not active, 'Invalid limits or unfinished run')
        branch = git('symbolic-ref', '--short', 'HEAD')
        require(not git('status', '--porcelain'), 'Start with a clean checkout')
        return dict(owner=owner, runId=uuid4().hex, branch=branch, slots=slots, total=total, scope=scope, mode=mode,
                    tickets={}, merged=state.get('merged', []))

    require(state, 'No run to resume')
    if command == 'takeover':
        require(args == (state['owner'],), 'Previous owner changed')
        state['owner'] = owner
        state.pop('inbox', None)
    require(owner == state['owner'], 'Another Control session owns this run')
    if not state.get('runId'):
        state['runId'] = uuid4().hex
    if command == 'takeover':
        return state
    if command in {'publish', 'progress', 'clear'}:
        key, *fields = args
        t = tickets.get(key)
        require(t and t['stage'] not in FINAL, 'No active assignment')
        if command == 'progress':
            inbox.progress(t, *fields)
        else:
            require(not fields, 'Unexpected options')
            if command == 'publish':
                inbox.publish(state, key, t, inbox.read_object())
            else:
                state.get('inbox', {}).pop(key, None)
        return state
    key, detail, *options = args
    require(not options or command in {'integrate', 'reviewed', 'followup', 'verified'}, 'Unexpected options')
    require(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]*', key), 'Invalid ticket ID')
    require(detail.strip(), 'Missing task ID or evidence')
    tree = (STATE.parent / 'trees' / key).absolute()
    branch = 'factory/' + key
    if command == 'reserve':
        require(detail in {'pilot-fast', 'pilot-standard', 'pilot-reasoning'}, 'Unknown Pilot profile')
        require(key not in tickets and key not in state['merged'], 'Already scheduled')
        require(len(active) < state['slots'] and len(tickets) < state['total'], 'No free slot or start budget')
        base = clean_head(state['branch'])
        mode = state.get('mode', 'manual')
        auto = mode != 'manual' and allows_auto(key)
        require(mode != 'auto-only' or auto, 'Not eligible for an automatic-only run')
        git('worktree', 'add', '-b', branch, str(tree), base)
        tickets[key] = dict(stage='reserved', profile=detail, base=base, tree=str(tree),
                            branch=branch, policy='auto' if auto else 'manual')
        return state

    t = tickets.get(key)
    require(t and t['stage'] not in FINAL, 'No active assignment')
    # A dispatch, transition or policy change supersedes the previous question.
    entries = state.get('inbox', {})
    outcome = entries.get(key, {}).get('reply', {}).get('state')
    if command in {'followup', 'integrate', 'verified'}:
        require(key not in entries or outcome == 'resolved', 'Resolve or clear the outstanding request first')
    if command == 'pilot' or outcome not in ('resolved', 'rejected'):
        entries.pop(key, None)
    if command == 'verified':
        require(t['stage'] == 'postmerge' and detail == t['merged_sha']
                and len(options) == 1 and options[0].strip(), 'Expected pending integration SHA and evidence')
        git('merge-base', '--is-ancestor', detail, 'refs/heads/' + state['branch'])
        t.update(stage='merged', verified_note=options[0])
        t.pop('activity', None)
        t.pop('summary', None)
        return state
    if t['stage'] == 'postmerge':
        require(command == 'abandoned', 'Already merged; verify or explicitly abandon the outstanding check')
    if command == 'manual':
        t.update(policy='manual', escalation=detail)
        return state
    if command == 'task':
        require(t['stage'] in {'pilot', 'review'}, 'No dispatch pending')
        field = t['stage'] + '_id'
        require(not t.get(field), 'Task already recorded')
        require(detail != t.get('pilot_id'), 'Pilot cannot review its own work')
        t[field] = detail
        return state
    if command != 'followup':
        t.pop('activity', None)
        t.pop('summary', None)
    if command == 'pilot':
        t.pop('tip', None)
        t.pop('followup', None)
    if command not in {'blocked', 'abandoned'}:
        require(t['stage'] in FROM.get(command, set()), 'Invalid transition')
    if command in {'ready', 'reviewed'}:
        require(t.get(t['stage'] + '_id'), 'No task recorded for this stage')
    if command == 'review':
        require('review' not in active, 'Review already occupied')
    if command in {'ready', 'review', 'reviewed', 'followup', 'integrate'}:
        tip = clean_head(branch, tree)
        if command == 'ready':
            require(tip != t['base'], 'No Pilot commit')
            git('merge-base', '--is-ancestor', t['base'], tip)
            t['tip'] = tip
        require(tip == t['tip'], 'Pilot commit changed; repeat review')
        if command == 'review':
            patch = (STATE.parent / f'{key}-{tip}.patch').absolute()
            with patch.open('wb') as out:
                subprocess.run(['git', 'diff', '--no-ext-diff', '--no-textconv',
                                t['base'], tip], stdout=out, check=True)
            t['patch'] = str(patch)
        if command == 'reviewed' and (options != ['auto'] or t.get('policy') != 'auto'
                                      or not allows_auto(key, t['base'], tip)):
            t['policy'] = 'manual'
        if command == 'followup':
            require(detail == tip and len(options) == 1 and inbox.text(options[0]),
                    'Expected exact reviewed SHA and public post-merge check')
            t.update(policy='manual', followup=options[0])
            return state
        if command == 'integrate':
            require(detail == tip and len(options) == 2, 'Expected exact reviewed SHA, mode and evidence')
            require('integrating' not in active, 'Reconcile interrupted integration first')
            integrate(state, key, t, tip, *options)
            return state
    if command in {'pilot', 'review'}:
        previous = t.pop(command + '_id', None)
        if previous:
            t['previous_' + command + '_id'] = previous
    t['stage'] = command
    t[command + '_note'] = detail
    return state


def report(state):
    # Answers are untrusted input. Show them only on explicit owner inspection.
    return dict(state, inbox={key: dict(entry['question'], reply=entry.get('reply'))
                              for key, entry in state.get('inbox', {}).items()})


def main(command='status', *args):
    require(Path(git('rev-parse', '--show-toplevel')) == Path.cwd(), 'Run at checkout root')
    directory = STATE.parent
    require(not directory.is_symlink(), 'Refusing linked state directory')
    if command == 'status':
        print(json.dumps(report(json.loads(STATE.read_text())), indent=2) if STATE.exists() else 'No local run')
        return
    require(Path('.git').is_dir(), 'Control must run in the main checkout')
    require(subprocess.run(['git', 'check-ignore', '-q', str(STATE)]).returncode == 0,
            'Ignore /.factory/ before dispatch')
    os.umask(0o077)
    data = inbox.read_object() if command == 'respond' else None
    if command == 'init':
        directory.mkdir(exist_ok=True)
    else:
        require(STATE.is_file() and not STATE.is_symlink(), 'No local run')
    lock_path = directory / 'control.lock'
    with lock_path.open('r' if command in ('respond', 'pending', 'wake') else 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(STATE.read_text()) if STATE.exists() else {}
        changed = True
        if command == 'respond':
            result, changed = inbox.submit(state, data)
        elif command in ('pending', 'wake', 'ack', 'finish'):
            require(state['owner'] and state['owner'] == os.environ.get('PI_SESSION_ID'),
                    'Another Control session owns this run')
            if command in ('pending', 'wake'):
                result = inbox.pending(state)
                if command == 'wake':
                    result = dict(runId=state.get('runId'), queued=[
                        e['question']['requestId'] for e in result if e['reply']['state'] == 'queued'])
                changed = False
            else:
                result = inbox.handle(state, command, *args)
        else:
            state = update(state, command, args)
            result = report(state)
        if changed:
            save(state)
        print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main(*sys.argv[1:])
