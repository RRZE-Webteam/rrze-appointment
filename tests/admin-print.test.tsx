import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { PrintBookingsModal } from '../src/admin/print-bookings-modal';
import { loadPrintBookings } from '../src/admin/api';
import type { PrintBooking, PrintResponse } from '../src/admin/types';

jest.mock(
	'@wordpress/element',
	() => ( {
		...require( 'react' ),
		createPortal: require( 'react-dom' ).createPortal,
		flushSync: require( 'react-dom' ).flushSync,
	} ),
	{ virtual: true }
);
jest.mock(
	'@wordpress/i18n',
	() => ( {
		__: ( text: string ) => text,
		sprintf: ( text: string, value: number ) =>
			text.replace( '%d', String( value ) ),
	} ),
	{ virtual: true }
);
jest.mock(
	'@wordpress/components',
	() => ( {
		Modal: ( { children }: any ) => <div role="dialog">{ children }</div>,
		Button: ( { children, type = 'button', onClick, disabled }: any ) => (
			<button type={ type } onClick={ onClick } disabled={ disabled }>
				{ children }
			</button>
		),
		SelectControl: ( {
			label,
			value,
			options,
			onChange,
			disabled,
		}: any ) => (
			<select
				aria-label={ label }
				value={ value }
				disabled={ disabled }
				onChange={ ( event ) => onChange( event.target.value ) }
			>
				{ options.map( ( option: any ) => (
					<option key={ option.value } value={ option.value }>
						{ option.label }
					</option>
				) ) }
			</select>
		),
		TextControl: ( { label, value, onChange }: any ) => (
			<input
				aria-label={ label }
				value={ value }
				onChange={ ( event ) => onChange( event.target.value ) }
			/>
		),
		Notice: ( { children }: any ) => <div role="alert">{ children }</div>,
	} ),
	{ virtual: true }
);
jest.mock( '../src/admin/api', () => ( {
	...jest.requireActual( '../src/admin/api' ),
	loadPrintBookings: jest.fn(),
} ) );
jest.mock( '@wordpress/api-fetch', () => jest.fn(), { virtual: true } );

const config = {
	url: '/bookings',
	cancelUrl: '/cancel',
	printUrl: '/print',
	nonce: 'test',
	canViewPast: true,
};
const fetchRows = jest.mocked( loadPrintBookings );
const denied = jest.fn();
let container: HTMLDivElement;
let root: Root;

/** Creates a printable booking with overridable site-local labels and host identity. */
function booking( values: Partial< PrintBooking > = {} ): PrintBooking {
	return {
		date: '2099-01-03',
		dateLabel: '3 January',
		title: 'Math',
		time: '10:00-10:30',
		hostKey: 'alpha',
		personName: 'Host',
		bookerName: 'Booker',
		...values,
	};
}

/** Supplies a fresh set of authorized rows for a mocked REST request. */
function response(
	items: PrintBooking[],
	overrides: Partial< PrintResponse > = {}
): PrintResponse {
	return { items, hasPastView: true, sensitiveMode: false, ...overrides };
}

/** Mirrors the administration screen releasing its modal after printing or denial. */
function Screen( { history }: { history: boolean } ) {
	const [ open, setOpen ] = useState( true );
	return (
		open && (
			<PrintBookingsModal
				config={ config }
				hasPastView={ history }
				onClose={ () => setOpen( false ) }
				onAccessError={ denied }
			/>
		)
	);
}

/** Mounts the real dialog and waits for its initial period request. */
async function open( history = true ) {
	await act( async () => {
		root.render( <Screen history={ history } /> );
	} );
}

/** Changes a period, host, or numeric input through its form event. */
async function change( label: string, value: string ) {
	const control = container.querySelector<
		HTMLSelectElement | HTMLInputElement
	>( `[aria-label="${ label }"]` )!;
	await act( async () => {
		const setter = Object.getOwnPropertyDescriptor(
			Object.getPrototypeOf( control ),
			'value'
		)!.set!;
		setter.call( control, value );
		control.dispatchEvent(
			new Event(
				control instanceof HTMLInputElement ? 'input' : 'change',
				{ bubbles: true }
			)
		);
	} );
}

/** Submits the dialog from the actual print button. */
async function print() {
	await act( async () => {
		container
			.querySelector< HTMLButtonElement >( '[type=submit]' )!
			.click();
	} );
}

beforeEach( () => {
	( globalThis as any ).IS_REACT_ACT_ENVIRONMENT = true;
	fetchRows.mockReset();
	denied.mockReset();
	container = document.createElement( 'div' );
	document.body.appendChild( container );
	root = createRoot( container );
	jest.spyOn( window, 'print' ).mockImplementation( () => {} );
} );

afterEach( async () => {
	await act( async () => {
		root.unmount();
	} );
	container.remove();
	jest.restoreAllMocks();
} );

it( 'prints fresh rows beyond the screen page, grouped by day, title and time, and removes the sheet after printing', async () => {
	const rows = Array.from( { length: 28 }, ( _, index ) =>
		booking( { time: `09:${ String( index ).padStart( 2, '0' ) }-10:00` } )
	);
	rows.push(
		booking( { title: 'Biology' } ),
		booking( { date: '2099-01-04', dateLabel: '4 January' } )
	);
	fetchRows
		.mockResolvedValueOnce(
			response( [ booking( { bookerName: 'Stale' } ) ] )
		)
		.mockResolvedValueOnce( response( [ ...rows ].reverse() ) );
	await open();
	await print();
	const sheet = document.querySelector< HTMLElement >(
		'body > .rrze-appointment-print'
	)!;
	expect( window.print ).toHaveBeenCalledTimes( 1 );
	expect( sheet.querySelectorAll( 'tbody tr' ) ).toHaveLength( rows.length );
	expect(
		Array.from(
			sheet.querySelectorAll( 'thead h3' ),
			( heading ) => heading.textContent
		)
	).toEqual( [ 'Biology', 'Math', 'Math' ] );
	expect(
		sheet.querySelectorAll( 'table' )[ 1 ].querySelector( 'tbody td' )!
			.textContent
	).toBe( '09:00 – 10:00' );
	expect(
		Array.from(
			sheet.querySelectorAll( 'thead time' ),
			( date ) => date.textContent
		)
	).toEqual( [ '3 January', '3 January', '4 January' ] );
	expect( sheet.querySelectorAll( 'thead h2' ) ).toHaveLength( 2 );
	expect( sheet.textContent ).not.toContain( 'Stale' );
	expect( fetchRows ).toHaveBeenCalledTimes( 2 );
	await act( async () => {
		window.dispatchEvent( new Event( 'afterprint' ) );
	} );
	expect( document.querySelector( '.rrze-appointment-print' ) ).toBeNull();
	expect(
		document.body.classList.contains( 'rrze-appointment-printing' )
	).toBe( false );
	expect( container.querySelector( '[role=dialog]' ) ).toBeNull();
} );

it( 'distinguishes identically named hosts by a visible appointment and prints only the selected host', async () => {
	const dataset = response( [
		booking(),
		booking( {
			hostKey: 'beta',
			title: 'Law',
			bookerName: 'Other booker',
		} ),
	] );
	fetchRows.mockResolvedValue( dataset );
	await open();
	const options = container.querySelectorAll(
		'select[aria-label="Appointment host"] option'
	);
	expect( options[ 1 ].textContent ).not.toEqual( options[ 2 ].textContent );
	await change( 'Appointment host', 'beta' );
	await print();
	const sheet = document.querySelector( '.rrze-appointment-print' )!;
	expect( sheet.querySelectorAll( 'tbody tr' ) ).toHaveLength( 1 );
	expect( sheet.textContent ).toContain( 'Other booker' );
	expect( sheet.textContent ).not.toContain( 'Math' );
} );

it( 'omits history, handles empty periods and requests just valid whole day counts', async () => {
	fetchRows.mockResolvedValue( response( [], { hasPastView: false } ) );
	await open( false );
	expect( container.textContent ).toContain( 'No appointments match' );
	expect(
		container.querySelector( 'option[value=past], option[value=all]' )
	).toBeNull();
	await change( 'Period', 'days' );
	expect( fetchRows ).toHaveBeenLastCalledWith(
		config,
		'days',
		7,
		expect.anything()
	);
	await change( 'Number of days, including today', '0' );
	await change( 'Number of days, including today', '2.5' );
	expect( fetchRows ).toHaveBeenCalledTimes( 2 );
	expect(
		container.querySelector< HTMLButtonElement >( '[type=submit]' )!
			.disabled
	).toBe( true );
	await change( 'Number of days, including today', '1' );
	expect( fetchRows ).toHaveBeenLastCalledWith(
		config,
		'days',
		1,
		expect.anything()
	);
} );

it( 'drops personal columns if sensitive mode was enabled between opening and printing', async () => {
	fetchRows
		.mockResolvedValueOnce( response( [ booking() ] ) )
		.mockResolvedValueOnce(
			response( [ booking() ], { sensitiveMode: true } )
		);
	await open();
	await print();
	const sheet = document.querySelector( '.rrze-appointment-print' )!;
	expect( sheet.textContent ).not.toMatch( /Host|Booker/ );
	expect( sheet.querySelectorAll( 'th' ) ).toHaveLength( 1 );
} );

it( 'clears a denied print through the management access gate without opening the native dialog', async () => {
	const failure = { data: { status: 403 } };
	fetchRows
		.mockResolvedValueOnce( response( [ booking() ] ) )
		.mockRejectedValueOnce( failure );
	await open();
	await print();
	expect( denied ).toHaveBeenCalledWith( failure );
	expect( window.print ).not.toHaveBeenCalled();
	expect( document.querySelector( '.rrze-appointment-print' ) ).toBeNull();
} );

it( 'ignores a late response when the user has closed the dialog', async () => {
	let complete!: ( value: PrintResponse ) => void;
	fetchRows
		.mockResolvedValueOnce( response( [ booking() ] ) )
		.mockImplementationOnce(
			() =>
				new Promise( ( resolve ) => {
					complete = resolve;
				} )
		);
	await open();
	await print();
	await act( async () => {
		container
			.querySelector< HTMLButtonElement >( 'button[type=button]' )!
			.click();
	} );
	await act( async () => {
		complete( response( [ booking() ] ) );
	} );
	expect( window.print ).not.toHaveBeenCalled();
	expect( document.querySelector( '.rrze-appointment-print' ) ).toBeNull();
} );
