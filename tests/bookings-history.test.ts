import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

type Booking = {
	slot: string;
	title: string;
	person_name: string;
	booker_name: string;
	booker_email: string;
	admin_anonymized: boolean;
};

type PrintRow = {
	title: string;
	personName: string;
	bookerName: string;
	hostKey: string;
};

/**
 * Runs a complete management request against real controllers and isolated booking storage.
 *
 * @param scenario Synthetic request, permission and database configuration.
 * @return Response, observed side effects and registered routes.
 */
function runScenario( scenario: Record< string, unknown > = {} ): {
	html: string;
	bookings: Booking[];
	storedSlots: string[];
	cancelTokens: string[];
	writes: number;
	apiReads: number;
	api: {
		status?: number;
		headers?: Record< string, string >;
		code?: string;
		data: any;
	};
	mails: Array< { to: string; plain: string } >;
	clearedHooks: unknown[];
	routes: Array< {
		route: string;
		methods: string;
		permission: string;
		args: Record< string, unknown >;
	} >;
} {
	return JSON.parse(
		execFileSync(
			'php',
			[ resolve( 'tests/fixtures/bookings-overview.php' ) ],
			{ input: JSON.stringify( scenario ), encoding: 'utf8' }
		)
	);
}

describe( 'retained booking queries', () => {
	it( 'keeps ongoing and upcoming bookings in the current view in the site timezone', () => {
		const { bookings } = runScenario();
		expect( bookings.map( ( booking ) => booking.title ) ).toEqual( [
			'Ongoing appointment',
			'Upcoming appointment',
			'Future appointment',
		] );
	} );

	it( 'shows completed bookings newest first only within the retention period, without deleting data', () => {
		const result = runScenario( { filter: { view: 'past' } } );
		expect( result.bookings.map( ( booking ) => booking.slot ) ).toEqual( [
			'2026-08-20 11:30-12:00',
			'2026-08-19 10:00-10:30',
			'2026-08-19 09:00-09:30',
			'2026-07-21 11:31-12:01',
		] );
		expect( result.storedSlots ).toContain( '2026-07-21 11:30-12:00' );
		expect( result.writes ).toBe( 0 );
	} );

	it.each( [ 0, -1 ] )(
		'does not expose past bookings with a retention of %i days',
		( retention ) => {
			expect(
				runScenario( { retention, filter: { view: 'past' } } ).bookings
			).toEqual( [] );
		}
	);

	it( 'applies changed retention settings and the exact appointment end boundary', () => {
		expect(
			runScenario( {
				retention: 1,
				filter: { view: 'past' },
			} ).bookings.map( ( booking ) => booking.title )
		).toEqual( [ 'Just ended appointment' ] );
		const beforeEnd = runScenario( {
			now: '2026-08-20 11:59:59',
			filter: { view: 'past' },
		} );
		expect(
			beforeEnd.bookings.some(
				( booking ) => booking.title === 'Just ended appointment'
			)
		).toBe( false );
	} );

	it( 'supports inclusive date and host filters in the past view', () => {
		const result = runScenario( {
			filter: {
				view: 'past',
				date_from: '2026-08-19',
				date_to: '2026-08-19',
				person_id: 1,
			},
		} );
		expect( result.bookings ).toHaveLength( 1 );
		expect( result.bookings[ 0 ] ).toMatchObject( {
			title: 'Recent appointment',
			booker_name: 'Alice Example',
			booker_email: 'alice@example.test',
		} );
	} );
} );

describe( 'authenticated booking administration API', () => {
	it.each( [ { canManage: true }, { canManage: false, userId: 7 } ] )(
		'allows administrators and explicitly listed site members: %j',
		( access ) => {
			const result = runScenario( access );
			expect( result.api.status ).toBe( 200 );
			expect( result.html ).toContain( 'id="rrze-appointment-admin"' );
			expect( result.html ).not.toContain( 'upcoming@example.test' );
		}
	);

	it.each( [
		{ canManage: false, userId: 0 },
		{ canManage: false, userId: 8 },
		{ canManage: false, userId: 7, allowedUsers: [] },
		{ canManage: false, userId: 7, member: false },
	] )(
		'denies the page and both API operations without permission: %j',
		( access ) => {
			for ( const cancel of [ false, true ] ) {
				const result = runScenario( {
					...access,
					cancel,
					params: { slot: '2026-08-20 12:30-13:00' },
				} );
				expect( result.api.code ).toBe( 'rrze_appointment_forbidden' );
				expect( result.api.data.status ).toBe( 403 );
				expect( result.html ).toContain(
					'No access to appointment management'
				);
				expect( result.html ).not.toContain(
					'id="rrze-appointment-admin"'
				);
				expect( result.html ).not.toContain( 'Private booker' );
				expect( result.writes ).toBe( 0 );
				expect( result.mails ).toHaveLength( 0 );
			}
		}
	);

	it.each( [ '', 'invalid' ] )(
		'requires a valid nonce for reading and cancelling: %s',
		( nonce ) => {
			for ( const cancel of [ false, true ] ) {
				const result = runScenario( {
					nonce,
					cancel,
					params: { slot: '2026-08-20 12:30-13:00' },
				} );
				expect( result.api.code ).toBe(
					'rrze_appointment_invalid_nonce'
				);
				expect( result.writes ).toBe( 0 );
				expect( result.mails ).toHaveLength( 0 );
			}
		}
	);

	it( 'registers protected routes and validates cancellation inputs', () => {
		const { routes } = runScenario();
		expect(
			routes.map( ( route ) => [
				route.route,
				route.methods,
				route.permission,
			] )
		).toEqual( [
			[ '/bookings', 'GET', 'allowRequest' ],
			[ '/bookings/cancel', 'POST', 'allowCancellation' ],
			[ '/bookings/print', 'GET', 'allowRequest' ],
		] );
		expect( routes[ 1 ].args ).toMatchObject( {
			slot: { type: 'string', required: true },
			reason: {
				type: 'string',
				maxLength: 2000,
				sanitize_callback: 'sanitize_textarea_field',
			},
		} );
	} );

	it( 'returns only retained bookings for the past view and prevents response caching', () => {
		const { api } = runScenario( { params: { view: 'past' } } );
		expect( api.headers?.[ 'Cache-Control' ] ).toBe( 'private, no-store' );
		expect( api.data ).toMatchObject( { view: 'past', hasPastView: true } );
		expect( api.data.items ).toHaveLength( 4 );
		expect(
			api.data.items.map( ( item: { title: string } ) => item.title )
		).not.toContain( 'Expired appointment' );
	} );

	it( 'falls back to current appointments if the retention period is zero', () => {
		const { api } = runScenario( {
			retention: 0,
			params: { view: 'past' },
		} );
		expect( api.data ).toMatchObject( {
			view: 'current',
			hasPastView: false,
		} );
		expect( api.data.items ).toHaveLength( 3 );
	} );

	it( 'expires the future-only view when the first overlapping appointment ends', () => {
		const booked = {
			'2026-08-20 11:30-12:45': { title: 'Long appointment' },
			'2026-08-20 11:50-12:15': { title: 'Short appointment' },
			'2026-08-20 10:00-11:00': { title: 'Already ended' },
		};
		const future = { userId: 7, role: 'future_viewers', booked };
		const current = runScenario( {
			...future,
			now: '2026-08-20 12:14:59.750',
		} ).api.data;
		expect( current.items.map( ( row: Booking ) => row.title ) ).toEqual( [
			'Long appointment',
			'Short appointment',
		] );
		expect( current.expiresInSeconds ).toBe( 0.25 );
		const refreshed = runScenario( {
			...future,
			now: '2026-08-20 12:15:00',
		} ).api.data;
		expect( refreshed.items ).toHaveLength( 1 );
		expect( refreshed.expiresInSeconds ).toBe( 30 * 60 );
		expect(
			runScenario( { ...future, now: '2026-08-20 12:45:00' } ).api.data
		).not.toHaveProperty( 'expiresInSeconds' );
		expect(
			runScenario( { ...future, role: 'viewers' } ).api.data
		).not.toHaveProperty( 'expiresInSeconds' );
	} );

	it( 'keeps the appointment title visible while excluding sensitive personal data and internal metadata', () => {
		for ( const sensitive of [ false, true ] ) {
			const { api } = runScenario( {
				sensitive,
				params: { view: 'past' },
			} );
			const hidden = api.data.items.find(
				( item: { id: string } ) => item.id === '2026-08-19 10:00-10:30'
			);
			expect( hidden ).toMatchObject( {
				title: 'Private topic',
				anonymized: true,
				personName: '',
				bookerName: '',
				bookerEmail: '',
			} );
			expect( Object.keys( hidden ).sort() ).toEqual(
				[
					'id',
					'date',
					'dateLabel',
					'time',
					'title',
					'personName',
					'bookerName',
					'bookerEmail',
					'anonymized',
				].sort()
			);
			expect( JSON.stringify( api ) ).not.toContain(
				'private@example.test'
			);
			if ( sensitive ) {
				expect( JSON.stringify( api ) ).not.toContain(
					'alice@example.test'
				);
				expect( JSON.stringify( api ) ).toContain(
					'Recent appointment'
				);
			}
		}
	} );

	it.each( [
		'2026-08-19 09:00-09:30',
		'2026-08-20 11:30-12:00',
		'2099-01-01 10:00-10:30',
	] )(
		'rejects ended or nonexistent bookings without side effects: %s',
		( slot ) => {
			const result = runScenario( { cancel: true, params: { slot } } );
			expect( result.api.data.status ).toBe( 409 );
			expect( result.writes ).toBe( 0 );
			expect( result.mails ).toHaveLength( 0 );
			expect( result.clearedHooks ).toHaveLength( 0 );
		}
	);

	it.each( [ true, false ] )(
		'cancels through the existing workflow and honors the reason setting: %s',
		( showReason ) => {
			const result = runScenario( {
				showReason,
				cancel: true,
				params: {
					slot: '2026-08-20 12:30-13:00',
					reason: '<b>Room closed</b>',
				},
			} );
			expect( result.api.status ).toBe( 200 );
			expect( result.storedSlots ).not.toContain(
				'2026-08-20 12:30-13:00'
			);
			expect( result.cancelTokens ).toEqual( [ 'other-booking' ] );
			expect( result.mails.map( ( mail ) => mail.to ) ).toEqual( [
				'host@example.test',
				'upcoming@example.test',
			] );
			result.mails.forEach( ( mail ) => {
				expect( mail.plain.includes( 'Room closed' ) ).toBe(
					showReason
				);
				expect( mail.plain ).not.toContain( '<b>' );
			} );
		}
	);

	it( 'retains the booking and all its links without sending mail on a failed cancellation write', () => {
		const slot = '2026-08-20 12:30-13:00';
		const result = runScenario( {
			cancel: true,
			params: { slot },
			failFirstWrite: true,
		} );

		expect( result.api.data.status ).toBe( 500 );
		expect( result.storedSlots ).toContain( slot );
		expect( result.cancelTokens ).toContain( 'old-string' );
		expect( result.cancelTokens ).toContain( 'old-structured' );
		expect( result.clearedHooks ).toEqual( [] );
		expect( result.mails ).toEqual( [] );
	} );
} );

describe( 'authorized print data', () => {
	it.each( [
		[ 'today', undefined, 3 ],
		[ 'days', 1, 3 ],
		[ 'days', 3, 3 ],
		[ 'days', 4, 4 ],
		[ 'days', Number.MAX_SAFE_INTEGER, 4 ],
		[ 'current', undefined, 3 ],
		[ 'past', undefined, 4 ],
		[ 'all', undefined, 7 ],
	] )(
		'returns retained rows for period %s and day count %s',
		( period, days, count ) => {
			const result = runScenario( {
				print: true,
				params: { period, days },
			} );
			expect( result.api.status ).toBe( 200 );
			expect( result.api.data.items ).toHaveLength( count );
			expect( result.api.headers?.[ 'Cache-Control' ] ).toContain(
				'no-store'
			);
			expect( JSON.stringify( result.api ) ).not.toContain(
				'Expired appointment'
			);
			expect( result.writes ).toBe( 0 );
		}
	);

	it( 'counts site calendar days across a daylight-saving transition', () => {
		const result = runScenario( {
			print: true,
			now: '2026-03-28 23:30:00',
			params: { period: 'days', days: 2 },
			booked: {
				'2026-03-29 23:00-23:30': { title: 'Sunday night' },
				'2026-03-30 00:00-00:30': { title: 'Monday morning' },
			},
		} );
		expect(
			result.api.data.items.map( ( row: PrintRow ) => row.title )
		).toEqual( [ 'Sunday night' ] );
	} );

	it( 'returns every booking when the selected period spans multiple table pages', () => {
		const booked = Object.fromEntries(
			Array.from( { length: 31 }, ( _, index ) => [
				`2026-12-${ String( index + 1 ).padStart(
					2,
					'0'
				) } 10:00-10:45`,
				{ title: `Office hour ${ index + 1 }` },
			] )
		);
		const result = runScenario( {
			print: true,
			booked,
			params: { period: 'current' },
		} );
		expect( result.api.data.items ).toHaveLength( 31 );
		expect( result.api.data.items[ 30 ].title ).toBe( 'Office hour 31' );
	} );

	it.each( [ 'viewers', 'future_viewers' ] )(
		'protects cancellations and respects read range for %s',
		( role ) => {
			const access = { role, userId: 7 };
			const canViewPast = role === 'viewers';
			const current = runScenario( access );
			expect( current.api.data ).toMatchObject( {
				canCancel: false,
				hasPastView: canViewPast,
			} );
			expect( current.html ).toContain( 'id="rrze-appointment-admin"' );
			const cancel = runScenario( {
				...access,
				cancel: true,
				params: { slot: '2026-08-20 12:30-13:00' },
			} );
			expect( cancel.api.data.status ).toBe( 403 );
			expect( cancel.apiReads ).toBe( 0 );
			expect( cancel.mails ).toHaveLength( 0 );
			expect( cancel.writes ).toBe( 0 );

			for ( const query of [
				{ params: { view: 'past' } },
				{ print: true, params: { period: 'past' } },
				{ print: true, params: { period: 'all' } },
			] ) {
				const result = runScenario( { ...access, ...query } );
				if ( canViewPast ) {
					expect( result.api.status ).toBe( 200 );
				} else {
					expect( result.api.data.status ).toBe( 403 );
					expect( result.apiReads ).toBe( 0 );
				}
			}
			for ( const params of [
				{ period: 'today' },
				{ period: 'days', days: 1 },
			] ) {
				const result = runScenario( {
					...access,
					print: true,
					params,
				} );
				expect(
					result.api.data.items.map( ( row: PrintRow ) => row.title )
				).toEqual(
					canViewPast
						? [
								'Just ended appointment',
								'Ongoing appointment',
								'Upcoming appointment',
						  ]
						: [ 'Ongoing appointment', 'Upcoming appointment' ]
				);
			}
		}
	);

	it( 'excludes historical rows from all periods at zero retention', () => {
		for ( const [ period, count ] of [
			[ 'today', 2 ],
			[ 'past', 0 ],
			[ 'all', 3 ],
		] ) {
			const result = runScenario( {
				retention: 0,
				print: true,
				params: { period },
			} );
			expect( result.api.data.hasPastView ).toBe( false );
			expect( result.api.data.items ).toHaveLength( Number( count ) );
		}
	} );

	it.each( [
		{ period: 'invalid' },
		{ period: 'days' },
		{ period: 'days', days: 0 },
		{ period: 'days', days: 1.5 },
		{ period: 'past', days: 2 },
	] )(
		'rejects invalid period parameters before reading bookings: %j',
		( params ) => {
			const result = runScenario( { print: true, params } );
			expect( result.api.data.status ).toBe( 400 );
			expect( result.apiReads ).toBe( 0 );
		}
	);

	it.each( [ { nonce: 'expired' }, { canManage: false, userId: 10 } ] )(
		'checks the session and grant before printing: %j',
		( access ) => {
			const result = runScenario( {
				...access,
				print: true,
				params: { period: 'all' },
			} );
			expect( result.api.data.status ).toBe( 403 );
			expect( result.apiReads ).toBe( 0 );
		}
	);

	it( 'groups identical host identities without exposing addresses and masks private records', () => {
		const manual = {
			person_name: 'Same Name',
			person_email: 'first@example.test',
			booker_name: 'Student',
			booker_email: 'student@example.test',
		};
		const booked = {
			'2026-08-21 09:00-09:20': manual,
			'2026-08-21 09:20-09:40': {
				...manual,
				person_email: 'second@example.test',
			},
			'2026-08-21 09:40-10:00': manual,
			'2026-08-21 10:00-10:20': { ...manual, person_id: 1 },
			'2026-08-21 10:20-10:40': { ...manual, person_id: 2 },
			'2026-08-21 10:40-11:00': { ...manual, admin_anonymized: true },
			'2026-08-21 11:00-11:20': {
				person_email: 'fallback@example.test',
				booker_name: 'booker@example.test',
			},
		};
		const result = runScenario( {
			print: true,
			booked,
			params: { period: 'all' },
		} );
		const rows: PrintRow[] = result.api.data.items;
		expect( Object.keys( rows[ 0 ] ).sort() ).toEqual(
			[
				'date',
				'dateLabel',
				'time',
				'title',
				'personName',
				'bookerName',
				'hostKey',
			].sort()
		);
		expect(
			new Set( rows.slice( 0, 5 ).map( ( row ) => row.hostKey ) ).size
		).toBe( 4 );
		expect( rows[ 0 ].hostKey ).toBe( rows[ 2 ].hostKey );
		expect( rows[ 0 ].bookerName ).toBe( 'Student' );
		expect( JSON.stringify( rows ) ).not.toContain( '@' );
		for ( const row of rows.slice( 5 ) ) {
			expect( row ).toMatchObject( {
				personName: '',
				bookerName: '',
				hostKey: '',
			} );
		}
		const sensitive = runScenario( {
			print: true,
			booked,
			sensitive: true,
			params: { period: 'all' },
		} );
		expect( sensitive.api.data.sensitiveMode ).toBe( true );
		for ( const row of sensitive.api.data.items ) {
			expect( row ).toMatchObject( {
				personName: '',
				bookerName: '',
				hostKey: '',
			} );
		}
	} );
} );
