import apiFetch from '@wordpress/api-fetch';
import { __ } from '@wordpress/i18n';
import type {
	AdminConfig,
	BookingsResponse,
	BookingView,
	PrintPeriod,
	PrintResponse,
} from './types';

/**
 * Loads authorized display data without browser caching.
 *
 * @param config WordPress REST configuration for this site.
 * @param view   Appointment period to display.
 * @param signal Abort signal for a superseded list request.
 * @return Visible bookings and the current account's actions.
 */
export function loadBookings(
	config: AdminConfig,
	view: BookingView,
	signal: AbortSignal
): Promise< BookingsResponse > {
	const url = new URL( config.url, window.location.href );
	url.searchParams.set( 'view', view );
	return apiFetch< BookingsResponse >( {
		url: url.href,
		headers: { 'X-WP-Nonce': config.nonce },
		credentials: 'same-origin',
		cache: 'no-store',
		signal,
	} );
}

/**
 * Fetches the currently authorized print fields for the selected site-local period.
 *
 * @param config WordPress REST configuration for this site.
 * @param period Calendar period selected in the print dialog.
 * @param days   Number of calendar days including today for a bounded range.
 * @param signal Abort signal for a changed selection or closed dialog.
 * @return Fresh printable bookings and their display permissions.
 */
export function loadPrintBookings(
	config: AdminConfig,
	period: PrintPeriod,
	days: number,
	signal: AbortSignal
): Promise< PrintResponse > {
	const url = new URL( config.printUrl, window.location.href );
	url.searchParams.set( 'period', period );
	if ( period === 'days' ) {
		url.searchParams.set( 'days', String( days ) );
	}
	return apiFetch< PrintResponse >( {
		url: url.href,
		headers: { 'X-WP-Nonce': config.nonce },
		credentials: 'same-origin',
		cache: 'no-store',
		signal,
	} );
}

/**
 * Submits a cancellation using the current WordPress and SSO sessions.
 *
 * @param config WordPress REST configuration for this site.
 * @param slot   Identifier of the selected booking.
 * @param reason Optional cancellation reason from the dialog.
 * @return Confirmation that can be shown to the user.
 */
export function cancelBooking(
	config: AdminConfig,
	slot: string,
	reason: string
): Promise< { message: string } > {
	return apiFetch< { message: string } >( {
		url: config.cancelUrl,
		method: 'POST',
		headers: { 'X-WP-Nonce': config.nonce },
		credentials: 'same-origin',
		cache: 'no-store',
		data: { slot, reason },
	} );
}

/**
 * Returns a server-provided safe error message or a generic fallback.
 *
 * @param error Rejection from the REST client.
 * @return Message for the request feedback area.
 */
export function requestErrorMessage( error: unknown ): string {
	if (
		error &&
		typeof error === 'object' &&
		'message' in error &&
		typeof error.message === 'string'
	) {
		return error.message;
	}
	return __( 'The request failed. Please try again.', 'rrze-appointment' );
}

/**
 * Recognizes authorization failures, including an unavailable SSO integration.
 *
 * @param error Rejection from the REST client.
 * @return Whether previously displayed booking data must be cleared.
 */
export function isAccessError( error: unknown ): boolean {
	if ( ! error || typeof error !== 'object' || ! ( 'data' in error ) ) {
		return false;
	}
	const data = error.data;
	if (
		'code' in error &&
		( error.code === 'rrze_appointment_sso_unavailable' ||
			error.code === 'rrze_appointment_access_unavailable' )
	) {
		return true;
	}
	return (
		!! data &&
		typeof data === 'object' &&
		'status' in data &&
		( data.status === 401 || data.status === 403 )
	);
}

/**
 * Identifies the error that an explicit SSO login can resolve.
 *
 * @param error Rejection from the REST client.
 * @return Whether to offer the SSO login action.
 */
export function needsSsoLogin( error: unknown ): boolean {
	return (
		!! error &&
		typeof error === 'object' &&
		'code' in error &&
		error.code === 'rrze_appointment_sso_required'
	);
}
