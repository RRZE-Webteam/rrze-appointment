import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { BookingsApp } from '../src/admin/bookings-app';
import { loadBookings } from '../src/admin/api';

let mockModalProps: any;
jest.mock( '@wordpress/element', () => require( 'react' ), { virtual: true } );
jest.mock(
	'@wordpress/i18n',
	() => ( {
		__: ( text: string ) => text,
		sprintf: ( text: string ) => text,
	} ),
	{ virtual: true }
);
jest.mock( '@wordpress/icons', () => ( { Icon: () => null } ), {
	virtual: true,
} );
jest.mock(
	'@wordpress/components',
	() => ( {
		Button: ( { children, onClick, disabled }: any ) => (
			<button onClick={ onClick } disabled={ disabled }>
				{ children }
			</button>
		),
		Notice: ( { children }: any ) => <div>{ children }</div>,
		Spinner: () => null,
	} ),
	{ virtual: true }
);
jest.mock( '@wordpress/dataviews/wp', () => ( {
	filterSortAndPaginate: ( data: any ) => ( {
		data,
		paginationInfo: { totalItems: data.length },
	} ),
	DataViews: ( { data, actions }: any ) => (
		<div>
			{ data.map( ( item: any ) =>
				actions.length ? (
					<button
						key={ item.id }
						onClick={ () => actions[ 0 ].callback( [ item ] ) }
					>
						{ item.bookerName }
					</button>
				) : (
					<span key={ item.id }>{ item.bookerName }</span>
				)
			) }
		</div>
	),
} ) );
jest.mock( '../src/admin/cancel-booking-modal', () => ( {
	CancelBookingModal: ( props: any ) => {
		mockModalProps = props;
		return <div>Open cancellation</div>;
	},
} ) );
jest.mock( '../src/admin/print-bookings-modal', () => ( {
	PrintBookingsModal: () => <div>Open print dialog</div>,
} ) );
jest.mock( '../src/admin/api', () => ( {
	...jest.requireActual( '../src/admin/api' ),
	loadBookings: jest.fn(),
} ) );
jest.mock( '@wordpress/api-fetch', () => jest.fn(), { virtual: true } );

/** Clicks a rendered control as a user would, including React state updates. */
async function clickText( host: HTMLElement, text: string ) {
	const button = Array.from( host.querySelectorAll( 'button' ) ).find(
		( el ) => el.textContent === text
	);
	expect( button ).toBeDefined();
	await act( async () => {
		button!.click();
	} );
}

describe( 'appointment access loss in an open administration screen', () => {
	it.each( [ 'timer', 'tab return' ] )(
		'removes ended bookings and the open print dialog on %s and fetches exactly one new list',
		async ( trigger ) => {
			jest.useFakeTimers();
			( globalThis as any ).IS_REACT_ACT_ENVIRONMENT = true;
			const host = document.createElement( 'div' );
			const root = createRoot( host );
			const config = {
				url: '/bookings',
				cancelUrl: '/cancel',
				printUrl: '/print',
				nonce: 'test',
				canViewPast: false,
			};
			const expiresInSeconds = trigger === 'timer' ? 5 : 60 * 86400;
			const calls = jest.mocked( loadBookings );
			calls.mockClear();
			( calls as jest.Mock )
				.mockResolvedValueOnce( {
					items: [
						{
							id: 'one',
							bookerName: 'Ongoing appointment',
							date: '2099-01-03',
							time: '10:00-11:00',
						},
					],
					view: 'current',
					hasPastView: false,
					canCancel: false,
					expiresInSeconds,
				} )
				.mockImplementationOnce( () => new Promise( () => {} ) );
			try {
				await act( async () => {
					root.render( <BookingsApp config={ config } /> );
				} );
				await clickText( host, 'Print appointments' );
				expect( host.textContent ).toContain( 'Open print dialog' );
				await act( async () => {
					jest.advanceTimersByTime( 100 );
				} );
				expect( calls ).toHaveBeenCalledTimes( 1 );
				await act( async () => {
					if ( trigger === 'timer' ) {
						jest.advanceTimersByTime( expiresInSeconds * 1000 );
					} else {
						jest.setSystemTime(
							Date.now() + expiresInSeconds * 1000
						);
					}
					document.dispatchEvent( new Event( 'visibilitychange' ) );
					window.dispatchEvent( new Event( 'pageshow' ) );
				} );
				expect( calls ).toHaveBeenCalledTimes( 2 );
				expect( host.textContent ).not.toMatch(
					/Ongoing appointment|Open print dialog/
				);
			} finally {
				await act( async () => {
					root.unmount();
				} );
				jest.useRealTimers();
			}
		}
	);
	it.each( [ true, false ] )(
		'shows allowed history and printing without cancellation controls for a reader (history: %s)',
		async ( history ) => {
			( globalThis as any ).IS_REACT_ACT_ENVIRONMENT = true;
			const host = document.createElement( 'div' );
			const root = createRoot( host );
			const originalUrl = window.location.href;
			window.history.replaceState( null, '', '?view=past' );
			const config = {
				url: '/bookings',
				cancelUrl: '/cancel',
				printUrl: '/print',
				nonce: 'test',
				canViewPast: history,
			};
			( loadBookings as jest.Mock ).mockResolvedValueOnce( {
				items: [
					{
						id: 'one',
						bookerName: 'Visible appointment',
						date: '2099-01-03',
						time: '10:00-11:00',
					},
				],
				view: history ? 'past' : 'current',
				hasPastView: history,
				canCancel: false,
				sensitiveMode: false,
			} );
			try {
				await act( async () => {
					root.render( <BookingsApp config={ config } /> );
				} );
				expect( loadBookings ).toHaveBeenLastCalledWith(
					config,
					history ? 'past' : 'current',
					expect.anything()
				);
				const buttons = Array.from(
					host.querySelectorAll( 'button' ),
					( button ) => button.textContent
				);
				expect( buttons ).toContain( 'Print appointments' );
				expect( buttons ).not.toContain( 'Visible appointment' );
				expect( buttons.includes( 'Past appointments' ) ).toBe(
					history
				);
				expect( host.textContent ).toContain( 'Visible appointment' );
			} finally {
				await act( async () => {
					root.unmount();
				} );
				window.history.replaceState( null, '', originalUrl );
			}
		}
	);
	it( 'clears appointments and dialogs and ignores a late successful response after denial', async () => {
		( globalThis as any ).IS_REACT_ACT_ENVIRONMENT = true;
		const host = document.createElement( 'div' );
		document.body.appendChild( host );
		const root = createRoot( host );
		const response = {
			items: [
				{
					id: 'slot',
					date: '2099-01-01',
					time: '10:00-10:30',
					bookerName: 'Private patient',
				},
			],
			view: 'current',
			hasPastView: true,
			canCancel: true,
			sensitiveMode: false,
			cancellationReasonEnabled: true,
		};
		let resolveLate!: ( value: unknown ) => void;
		( loadBookings as jest.Mock )
			.mockResolvedValueOnce( response )
			.mockImplementationOnce(
				() =>
					new Promise( ( resolve ) => {
						resolveLate = resolve;
					} )
			);
		const config = {
			url: '/bookings',
			printUrl: '/bookings/print',
			canViewPast: true,
			cancelUrl: '/cancel',
			nonce: 'test',
			accessMessages: {
				rrze_appointment_forbidden: {
					title: 'No access',
					description: 'Contact a responsible person.',
					action: 'dashboard',
				},
			},
		};
		try {
			await act( async () => {
				root.render( <BookingsApp config={ config } /> );
			} );
			expect( host.textContent ).toContain( 'Private patient' );
			await clickText( host, 'Private patient' );
			expect( host.textContent ).toContain( 'Open cancellation' );
			const pendingCancellation = mockModalProps.onAccessError;
			await clickText( host, 'Refresh' );
			await act( async () => {
				pendingCancellation( {
					code: 'rrze_appointment_forbidden',
					data: { status: 403 },
				} );
			} );
			await act( async () => {
				resolveLate( response );
			} );
			expect( host.textContent ).toContain( 'No access' );
			expect( host.textContent ).not.toContain( 'Private patient' );
			expect( host.textContent ).not.toContain( 'Open cancellation' );
			expect( document.activeElement ).toBe(
				host.querySelector( '[role="alert"]' )
			);
		} finally {
			await act( async () => {
				root.unmount();
			} );
			host.remove();
		}
	} );
} );
