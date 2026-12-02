import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

type Period = 'day' | 'week' | 'month';
type Settings = {
	shared?: boolean;
	disableSso?: boolean;
	bookingLimit?: number;
	bookingLimitPeriod?: Period;
	bookingMaxAdvance?: number;
};
type Step =
	| {
			action: 'book' | 'subscribe';
			slot: string;
			email?: string;
			ssoEmail?: string;
			block?: 'other';
			page?: 42 | 43;
	  }
	| {
			action:
				| 'confirm'
				| 'preview'
				| 'cancel'
				| 'cancelPending'
				| 'claim'
				| 'legacy'
				| 'legacyOpening';
			slot: string;
	  }
	| { action: 'edit'; attributes: Record< string, unknown > }
	| { action: 'clock'; now: string }
	| { action: 'cleanup' | 'expireRequests' };

interface Result {
	success: boolean;
	message: string;
	pending: string[];
	booked: string[];
	cancelTokens: number;
	subscriptions: number;
	deliveries: number;
	removed?: number;
	historyGroups?: number;
}

/**
 * Runs one visitor story with its own site, frozen clock and mail sink.
 *
 * @param settings Published block settings.
 * @param steps    Public operations in visitor order.
 * @return Response and stored state after each step.
 */
function scenario( settings: Settings, ...steps: Step[] ): Result[] {
	return JSON.parse(
		execFileSync(
			'php',
			[ resolve( 'tests/fixtures/booking-limit.php' ) ],
			{
				input: JSON.stringify( {
					settings: { disableSso: false, ...settings },
					steps,
				} ),
				encoding: 'utf8',
			}
		)
	);
}

/**
 * Requests a free slot using the default visitor or a second email address.
 *
 * @param slot  Local appointment date and time range.
 * @param email Submitted guest address.
 * @return Public booking step.
 */
function book( slot: string, email = 'lea@example.test' ): Step {
	return { action: 'book', slot, email };
}

/**
 * Requires a user-facing quota explanation so an unrelated error cannot pass.
 *
 * @param result Public response to the over-limit request.
 */
function expectQuotaRejection( result: Result ): void {
	expect( result.success ).toBe( false );
	expect( result.message ).toMatch(
		/limit|maximum|quota|too many appointments/i
	);
}

const monday = '2026-12-28 09:00-09:30';
const wednesday = '2026-12-30 09:00-09:30';
const friday = '2027-01-01 09:00-09:30';
const nextMonday = '2027-01-04 09:00-09:30';
const twoPerWeek: Settings = { bookingLimit: 2, bookingLimitPeriod: 'week' };
const onePerWeek: Settings = { bookingLimit: 1, bookingLimitPeriod: 'week' };

describe( 'personal booking limit', () => {
	it( 'rejects the third free slot in the same week and leaves it available to another visitor', () => {
		const [ first, second, third, other ] = scenario(
			twoPerWeek,
			book( monday ),
			book( wednesday ),
			book( friday ),
			{ action: 'book', slot: friday, ssoEmail: 'alex@example.test' }
		);

		expect( first.success ).toBe( true );
		expect( second ).toMatchObject( {
			success: true,
			pending: [ monday, wednesday ],
			deliveries: 2,
			cancelTokens: 2,
		} );
		expectQuotaRejection( third );
		expect( third ).toMatchObject( {
			pending: second.pending,
			booked: [],
			deliveries: 2,
			cancelTokens: 2,
		} );
		expect( other ).toMatchObject( {
			success: true,
			pending: [ monday, wednesday, friday ],
			deliveries: 3,
		} );
	} );

	it.each( [
		{},
		{ bookingLimit: 0, bookingLimitPeriod: 'week' },
	] as Settings[] )(
		'allows all three free slots with an unlimited block: %j',
		( settings ) => {
			const results = scenario(
				settings,
				book( monday ),
				book( wednesday ),
				book( friday )
			);
			expect( results.map( ( result ) => result.success ) ).toEqual( [
				true,
				true,
				true,
			] );
		}
	);

	it.each< [ Period, string, string, string ] >( [
		[
			'day',
			'2026-12-31 09:00-09:30',
			'2026-12-31 23:00-23:30',
			'2027-01-01 00:00-00:30',
		],
		[ 'week', monday, '2027-01-03 23:00-23:30', '2027-01-04 00:00-00:30' ],
		[ 'month', monday, '2026-12-31 23:00-23:30', '2027-01-01 00:00-00:30' ],
	] )(
		'uses the local start of each %s in Europe/Berlin',
		( period, first, same, next ) => {
			const [ initial, withinPeriod, newPeriod ] = scenario(
				{ bookingLimit: 1, bookingLimitPeriod: period },
				book( first ),
				book( same ),
				book( next )
			);
			expect( initial.success ).toBe( true );
			expect( newPeriod.success ).toBe( true );
			expectQuotaRejection( withinPeriod );
		}
	);

	it( 'counts confirmation exactly once alongside another open reservation', () => {
		const [ first, confirmed, second, third ] = scenario(
			twoPerWeek,
			book( monday ),
			{ action: 'confirm', slot: monday },
			book( wednesday ),
			book( friday )
		);
		expect( first.success ).toBe( true );
		expect( confirmed ).toMatchObject( {
			booked: [ monday ],
			pending: [],
		} );
		expect( second.success ).toBe( true );
		expectQuotaRejection( third );
	} );

	it.each< { state: string; setup: Step[]; release: Step } >( [
		{
			state: 'confirmed',
			setup: [ { action: 'confirm', slot: monday } ],
			release: { action: 'cancel', slot: monday },
		},
		{
			state: 'pending',
			setup: [],
			release: { action: 'cancelPending', slot: monday },
		},
		{
			state: 'expired',
			setup: [],
			release: { action: 'clock', now: '2026-12-20 09:30' },
		},
	] )(
		'releases the quota place after cancellation or expiry ($state)',
		( { setup, release } ) => {
			const results = scenario(
				onePerWeek,
				book( monday ),
				...setup,
				book( wednesday ),
				release,
				book( friday )
			);
			expect( results[ 0 ].success ).toBe( true );
			const [ atCapacity, released, retry ] = results.slice( -3 );
			expect( released.success ).toBe( true );
			expect( retry ).toMatchObject( { success: true } );
			expectQuotaRejection( atCapacity );
			expect( retry.pending ).toEqual( [ friday ] );
		}
	);

	it( 'shares guest and SSO bookings under the authenticated email after a block edit', () => {
		const [ guest, confirmed, , sso ] = scenario(
			{ ...onePerWeek, disableSso: true },
			book( monday ),
			{ action: 'confirm', slot: monday },
			{ action: 'edit', attributes: { disableSso: false } },
			book( friday, 'ignored@example.test' )
		);
		expect( guest.pending ).toEqual( [] );
		expect( confirmed.booked ).toEqual( [ monday ] );
		expectQuotaRejection( sso );
	} );

	it( 'keeps the guest response and calendar identical until the mailbox owner confirms', () => {
		const [ first, preview, confirmed, full, blocked, other ] = scenario(
			{ ...onePerWeek, disableSso: true },
			book( monday ),
			{ action: 'preview', slot: monday },
			{ action: 'confirm', slot: monday },
			book( wednesday ),
			{ action: 'confirm', slot: wednesday },
			book( friday, 'other@example.test' )
		);
		for ( const response of [ first, full, other ] ) {
			expect( response ).toMatchObject( {
				success: true,
				message: first.message,
				pending: [],
			} );
		}
		expect( preview.booked ).toEqual( [] );
		expect( confirmed.booked ).toEqual( [ monday ] );
		expectQuotaRejection( blocked );
		expect( blocked.booked ).toEqual( [ monday ] );
	} );

	it( 'expires unanswered guest requests and their cancellation links without holding a slot', () => {
		const [ request, , cleanup ] = scenario(
			{ ...onePerWeek, disableSso: true },
			book( monday ),
			{ action: 'clock', now: '2026-12-20 09:31' },
			{ action: 'expireRequests' }
		);
		expect( request ).toMatchObject( { pending: [], cancelTokens: 1 } );
		expect( cleanup ).toMatchObject( {
			pending: [],
			booked: [],
			cancelTokens: 0,
		} );
	} );

	it( 'keeps the original quota after renaming an offer and isolates a second block on the same page', () => {
		const [ first, , renamed, other ] = scenario(
			onePerWeek,
			book( monday ),
			{
				action: 'edit',
				attributes: { title: 'Changed consultation title' },
			},
			book( wednesday ),
			{ action: 'book', block: 'other', slot: friday }
		);
		expect( first.success ).toBe( true );
		expect( other.success ).toBe( true );
		expectQuotaRejection( renamed );
	} );

	it( 'leaves a historical booking without a block identifier unattributed', () => {
		const [ legacy, first, second ] = scenario(
			onePerWeek,
			{ action: 'legacy', slot: monday },
			book( wednesday ),
			book( friday )
		);
		expect( legacy.booked ).toEqual( [ monday ] );
		expect( first.success ).toBe( true );
		expectQuotaRejection( second );
	} );

	it( 'remembers an attended appointment until the week ends after zero-day retention cleanup', () => {
		const [ first, confirmed, , cleanup, sameWeek, nextWeek ] = scenario(
			onePerWeek,
			book( monday ),
			{ action: 'confirm', slot: monday },
			{ action: 'clock', now: '2026-12-29 12:00' },
			{ action: 'cleanup' },
			book( wednesday ),
			book( nextMonday )
		);
		expect( first.success ).toBe( true );
		expect( confirmed.booked ).toEqual( [ monday ] );
		expect( cleanup ).toMatchObject( {
			removed: 1,
			booked: [],
			cancelTokens: 0,
			retainsVisitorEmail: false,
		} );
		expect( nextWeek.success ).toBe( true );
		expectQuotaRejection( sameWeek );
	} );

	it( 'uses the current maximum and period for bookings made while unlimited', () => {
		const [ initial, , weekly, , daily, , increased ] = scenario(
			{},
			book( monday ),
			{ action: 'edit', attributes: onePerWeek },
			book( wednesday ),
			{ action: 'edit', attributes: { bookingLimitPeriod: 'day' } },
			book( wednesday ),
			{
				action: 'edit',
				attributes: { bookingLimit: 3, bookingLimitPeriod: 'week' },
			},
			book( friday )
		);
		expect( initial.success ).toBe( true );
		expectQuotaRejection( weekly );
		expect( daily.success ).toBe( true );
		expect( increased.success ).toBe( true );
	} );

	it( 'shares a synchronized offer across pages and isolates ordinary page copies', () => {
		const steps: Step[] = [
			book( monday ),
			{ action: 'book', page: 43, slot: wednesday },
		];
		expectQuotaRejection(
			scenario( { ...onePerWeek, shared: true }, ...steps )[ 1 ]
		);
		expect( scenario( onePerWeek, ...steps )[ 1 ].success ).toBe( true );
	} );

	it( 'prunes expired daily counts even when there are no more bookings to delete', () => {
		const results = scenario(
			onePerWeek,
			book( monday ),
			{ action: 'confirm', slot: monday },
			{ action: 'clock', now: '2026-12-29 09:00' },
			{ action: 'cleanup' },
			{ action: 'cleanup' },
			{ action: 'clock', now: '2027-01-04 00:00' },
			{ action: 'cleanup' }
		);
		expect(
			results.slice( 3 ).map( ( step ) => step.historyGroups )
		).toEqual( [ 1, 1, 1, 0 ] );
	} );

	it( 'claims under the rule currently published and keeps ambiguous older links unconsumed', () => {
		const later = '2026-12-28 09:30-10:00';
		const results = scenario(
			{ bookingMaxAdvance: 1440 },
			{ action: 'clock', now: '2026-12-27 09:00' },
			{ action: 'subscribe', slot: later },
			book( monday ),
			{ action: 'confirm', slot: monday },
			{ action: 'edit', attributes: onePerWeek },
			{ action: 'clock', now: '2026-12-27 09:30' },
			{ action: 'claim', slot: later },
			{ action: 'legacyOpening', slot: later },
			{ action: 'claim', slot: later }
		);
		expectQuotaRejection( results[ 6 ] );
		expect( results[ 8 ] ).toMatchObject( {
			success: false,
			subscriptions: 1,
			pending: [],
			message: expect.stringMatching( /return to the appointment page/i ),
		} );
	} );

	it( 'allows a subscription, checks quota on claim and permits retry when a reservation is cancelled', () => {
		// At 09:00 on Sunday, only the first of two Monday appointments has opened.
		const later = '2026-12-28 09:30-10:00';
		const [
			,
			subscription,
			first,
			confirmed,
			,
			atLimit,
			cancelled,
			retry,
		] = scenario(
			{ ...onePerWeek, bookingMaxAdvance: 1440 },
			{ action: 'clock', now: '2026-12-27 09:00' },
			{ action: 'subscribe', slot: later },
			book( monday ),
			{ action: 'confirm', slot: monday },
			{ action: 'clock', now: '2026-12-27 09:30' },
			{ action: 'claim', slot: later },
			{ action: 'cancel', slot: monday },
			{ action: 'claim', slot: later }
		);
		expect( subscription ).toMatchObject( {
			success: true,
			subscriptions: 1,
			pending: [],
		} );
		expect( first.success ).toBe( true );
		expect( confirmed.booked ).toEqual( [ monday ] );
		expectQuotaRejection( atLimit );
		expect( atLimit ).toMatchObject( { subscriptions: 1, pending: [] } );
		expect( cancelled.success ).toBe( true );
		expect( retry ).toMatchObject( {
			success: true,
			subscriptions: 0,
			pending: [ later ],
		} );
	} );
} );
