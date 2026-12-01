import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const slot = '2026-12-28 09:30-10:00';
const earlier = '2026-12-28 09:00-09:30';
const beforeOpening = { action: 'clock', now: '2026-12-27 09:00' };
const afterOpening = { action: 'clock', now: '2026-12-27 09:30' };
const unlimitedLegacyBlock = {
	action: 'edit',
	attributes: { bookingLimitId: '', bookingLimit: 0 },
};

interface OpeningResult {
	success: boolean;
	message: string;
	subscriptions: number;
	pending: string[];
	redirectUrl?: string;
}

/**
 * Runs opening subscriptions through the public controller and claims their individual links.
 *
 * @param steps  Public requests, saved block edits and clock changes.
 * @param shared Whether both pages use the same synchronized pattern.
 * @return Public outcomes and the state of each subscription.
 */
function openings(
	steps: Record< string, unknown >[],
	shared = false
): OpeningResult[] {
	const settings = {
		bookingLimit: 1,
		bookingLimitPeriod: 'week',
		bookingMaxAdvance: 1440,
		shared,
	};
	return JSON.parse(
		execFileSync(
			'php',
			[ resolve( 'tests/fixtures/booking-limit.php' ) ],
			{
				encoding: 'utf8',
				input: JSON.stringify( { settings, steps } ),
			}
		)
	);
}

describe( 'offer-specific opening notifications', () => {
	it( 'keeps one subscription per offer and checks the quota of the link selected', () => {
		const results = openings( [
			beforeOpening,
			{ action: 'edit', attributes: { disableSso: false } },
			{ action: 'subscribe', slot },
			{ action: 'subscribe', block: 'other', slot },
			{ action: 'subscribe', block: 'other', slot },
			{ action: 'book', slot: earlier },
			{ action: 'confirm', slot: earlier },
			afterOpening,
			{ action: 'claim', slot },
			{ action: 'claim', block: 'other', slot },
		] );
		expect( results[ 2 ].redirectUrl ).not.toEqual(
			results[ 3 ].redirectUrl
		);
		expect( results[ 4 ] ).toMatchObject( {
			success: true,
			subscriptions: 2,
			redirectUrl: results[ 3 ].redirectUrl,
		} );
		expect( results[ 8 ] ).toMatchObject( {
			success: false,
			message: expect.stringMatching( /booking limit/i ),
			subscriptions: 2,
		} );
		expect( results[ 9 ] ).toMatchObject( {
			success: true,
			subscriptions: 1,
			pending: [ slot ],
		} );
	} );

	it( 'recognizes the same unlimited block in a synchronized pattern on two pages', () => {
		const results = openings(
			[
				beforeOpening,
				unlimitedLegacyBlock,
				{ action: 'subscribe', page: 42, slot },
				{ action: 'subscribe', page: 43, slot },
				afterOpening,
				{ action: 'claim', slot },
			],
			true
		);
		expect( results[ 3 ] ).toMatchObject( {
			success: true,
			subscriptions: 1,
			redirectUrl: results[ 2 ].redirectUrl,
		} );
		expect( results[ 5 ] ).toMatchObject( {
			success: true,
			subscriptions: 0,
			pending: [ slot ],
		} );
	} );

	it( 'keeps an ambiguous historical link separate from a fresh selection of the unlimited block', () => {
		const results = openings( [
			beforeOpening,
			unlimitedLegacyBlock,
			{ action: 'subscribe', block: 'other', slot },
			{ action: 'legacyOpening', block: 'other', slot },
			{ action: 'subscribe', slot },
			afterOpening,
			{ action: 'claim', block: 'other', slot },
			{ action: 'claim', slot },
		] );
		expect( results[ 4 ].subscriptions ).toBe( 2 );
		expect( results[ 6 ] ).toMatchObject( {
			success: false,
			subscriptions: 2,
			message: expect.stringMatching( /return to the appointment page/i ),
		} );
		expect( results[ 7 ] ).toMatchObject( {
			success: true,
			subscriptions: 1,
			pending: [ slot ],
		} );
	} );

	it( 'checks the current offer quota for an unambiguous historical link', () => {
		const results = openings( [
			beforeOpening,
			{ action: 'edit', attributes: { disableSso: false } },
			{
				action: 'edit',
				block: 'other',
				attributes: { endTime: '09:30' },
			},
			{ action: 'subscribe', slot },
			{ action: 'legacyOpening', slot },
			{ action: 'book', slot: earlier },
			{ action: 'confirm', slot: earlier },
			afterOpening,
			{ action: 'claim', slot },
			{ action: 'cancel', slot: earlier },
			{ action: 'claim', slot },
		] );
		expect( results[ 8 ] ).toMatchObject( {
			success: false,
			subscriptions: 1,
			message: expect.stringMatching( /booking limit/i ),
		} );
		expect( results[ 10 ] ).toMatchObject( {
			success: true,
			subscriptions: 0,
			pending: [ slot ],
		} );
	} );

	it( 'requests a new selection when the stored block without an ID has changed', () => {
		const results = openings( [
			beforeOpening,
			unlimitedLegacyBlock,
			{ action: 'subscribe', slot },
			{
				action: 'edit',
				attributes: { title: 'Replacement consultation' },
			},
			afterOpening,
			{ action: 'claim', slot },
		] );
		expect( results[ 5 ] ).toMatchObject( {
			success: false,
			subscriptions: 1,
			pending: [],
			message: expect.stringMatching( /return to the appointment page/i ),
		} );
	} );
} );
