"""Verify the installed plugin's synced and detached offers through WordPress, HTTP and captured email."""

from datetime import datetime, timedelta
from email import policy
from email.parser import BytesParser
from html.parser import HTMLParser
import json
import re
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4
from zoneinfo import ZoneInfo

from mixed_workflows import accepted, form


class OfferForms(HTMLParser):
    """Read the selectors and available slot values submitted by the public booking interface."""

    def __init__(self):
        """Track appointment forms in their rendered document order."""
        super().__init__()
        self.offers = []
        self.active_offer = None

    def handle_starttag(self, tag, attrs):
        """Collect each appointment form and the radio inputs belonging to it."""
        fields = dict(attrs)
        if tag == 'form' and 'rrze-appointment' in fields.get('class', '').split():
            self.active_offer = {'post_id': fields['data-post-id'], 'block_id': fields['data-block-id'], 'slots': []}
            self.offers.append(self.active_offer)
        elif tag == 'input' and self.active_offer is not None and fields.get('name') == 'rrze_appointment_slot' and fields.get('type') == 'radio':
            self.active_offer['slots'].append(fields['value'])

    def handle_endtag(self, tag):
        """Stop attributing controls when the current form closes."""
        if tag == 'form':
            self.active_offer = None


def publish(audit, kind, title, content):
    """Publish a page or synced pattern through WordPress in the isolated audit installation."""
    return int(audit.wp(['post', 'create', '--porcelain', '--post_status=publish',
                         '--post_type=' + kind, '--post_title=' + title, '--post_content=' + content]))


def read_offers(audit, page_id, expected):
    """Load actual rendered forms and the public AJAX configuration supplied to their script."""
    response = audit.http(audit.config['nat_url'] + '?page_id=' + str(page_id))
    parser = OfferForms()
    parser.feed(response['body'])
    assignment = re.search(r'\bvar\s+rrze_appointment\s*=\s*', response['body'])
    if response['status'] != 200 or len(parser.offers) != expected or not assignment:
        raise RuntimeError(f'Expected {expected} public appointment forms and their script configuration (HTTP {response["status"]}).')
    config, _ = json.JSONDecoder().raw_decode(response['body'][assignment.end():])
    return parser.offers, config


def submit_and_confirm(audit, offer, config, slot, email):
    """Submit one rendered offer, read the emailed link, and POST its genuine confirmation form."""
    mail_dir = audit.root / 'mail'
    before = set(mail_dir.glob('*.eml'))
    response = audit.http(config['ajaxUrl'], {
        'action': 'rrze_appointment_book', 'nonce': config['nonce'], 'post_id': offer['post_id'],
        'block_id': offer['block_id'], 'booker_name': 'Pattern audit visitor', 'booker_email': email, 'slot': slot,
    })
    if not accepted(response) or json.loads(response['body'])['data'].get('reserved') is not False:
        raise RuntimeError('Expected the guest booking request to be accepted for email verification.')
    links = set()
    for path in set(mail_dir.glob('*.eml')) - before:
        message = BytesParser(policy=policy.default).parsebytes(path.read_bytes())
        if email not in [address.addr_spec for address in message['To'].addresses]:
            continue
        plain = message.get_body(preferencelist=('plain',)).get_content()
        for url in re.findall(r'https?://[^\s<>"]+', plain):
            if 'rrze_appt_confirm' in parse_qs(urlsplit(url).query):
                links.add(url)
    if len(links) != 1:
        raise RuntimeError(f'Expected one confirmation link in mail to the synthetic visitor, found {len(links)}.')
    url = links.pop()
    fields = form(audit.http(url), 'rrze_appt_questions_nonce')
    return audit.http(url, fields)


def run_pattern_offers(audit):
    """Check both copies' independent quotas and a shared pattern across pages in each render order."""
    audit.restore(name='setup')
    today = datetime.now(ZoneInfo('Europe/Berlin')).date()
    future = today + timedelta(days=7 - today.weekday())
    attrs = {
        'title': 'Pattern quota fixture', 'personName': 'Pattern audit host', 'personEmail': 'host@example.test',
        'disableSso': True, 'bookingLimit': 1, 'bookingLimitPeriod': 'week', 'bookingLimitId': str(uuid4()),
        'selectedDates': [future.isoformat()], 'startTime': '09:00', 'endTime': '14:00', 'duration': 30,
    }
    block = '<!-- wp:rrze/appointment ' + json.dumps(attrs, separators=(',', ':')) + ' /-->'
    pattern = publish(audit, 'wp_block', 'Shared consultation', block)
    reference = '<!-- wp:block {"ref":' + str(pattern) + '} /-->'
    single = publish(audit, 'page', 'Shared offer only', reference)
    expected_bookings = set()
    for pattern_index, label in enumerate(('pattern-first', 'copy-first')):
        contents = [reference, block] if pattern_index == 0 else [block, reference]
        page = publish(audit, 'page', label, '\n\n'.join(contents))
        combined, config = read_offers(audit, page, 2)
        [shared], shared_config = read_offers(audit, single, 1)
        synced, detached = combined[pattern_index], combined[1 - pattern_index]
        distinct = synced['block_id'] == shared['block_id'] != detached['block_id']
        audit.check('rendered-offer-identities-' + label, distinct)
        available = sorted(set(shared['slots']) & set(synced['slots']) & set(detached['slots']))
        if len(available) < 3:
            raise RuntimeError('Expected three common free times in the rendered public forms.')
        first, second, third = available[:3]
        email = label + '@example.test'
        outcomes = [
            submit_and_confirm(audit, synced, config, first, email),
            submit_and_confirm(audit, shared, shared_config, second, email),
            submit_and_confirm(audit, detached, config, second, email),
            submit_and_confirm(audit, detached, config, third, email),
        ]
        statuses = [outcome['status'] for outcome in outcomes]
        quota_errors = all(re.search(r'booking limit|buchungslimit', outcomes[i]['body'], re.I) for i in (1, 3))
        expected_bookings.update((first, second))
        state = audit.fixture('logical-slots')
        audit.check('email-confirmed-offer-quotas-' + label,
                    statuses == [200, 409, 200, 409] and quota_errors and set(state['booked']) == expected_bookings and not state['pending'],
                    confirmation_statuses=statuses, confirmed=len(state['booked']), reserved=len(state['pending']))
