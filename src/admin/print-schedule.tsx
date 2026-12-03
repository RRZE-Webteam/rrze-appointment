import { createPortal, useLayoutEffect } from '@wordpress/element';
import { __ } from '@wordpress/i18n';
import type { PrintBooking } from './types';

interface PrintDay {
	label: string;
	sessions: Map< string, PrintBooking[] >;
}

/**
 * Groups printable rows by day and appointment title, ordered by start time.
 *
 * @param bookings Freshly authorized rows for the selected period and host.
 * @return Days in chronological order, with titles in the page language.
 */
function groupByDay( bookings: PrintBooking[] ): Map< string, PrintDay > {
	const collator = new Intl.Collator(
		document.documentElement.lang || undefined
	);
	const rows = [ ...bookings ].sort(
		( first, second ) =>
			first.date.localeCompare( second.date ) ||
			collator.compare( first.title, second.title ) ||
			first.time.localeCompare( second.time )
	);
	const days = new Map< string, PrintDay >();
	for ( const row of rows ) {
		let day = days.get( row.date );
		if ( ! day ) {
			day = { label: row.dateLabel, sessions: new Map() };
			days.set( row.date, day );
		}
		const session = day.sessions.get( row.title );
		if ( session ) {
			session.push( row );
		} else {
			day.sessions.set( row.title, [ row ] );
		}
	}
	return days;
}

export interface PrintScheduleData {
	rows: PrintBooking[];
	showNames: boolean;
	period: string;
	hostName: string;
}

/**
 * Mounts the paper layout outside WordPress chrome for the native print dialog.
 *
 * @param props          Schedule and callback used when the print dialog closes.
 * @param props.schedule Bookings and labels for this print operation only.
 * @param props.onClose  Discards the sheet on print, cancellation or page exit.
 * @return Print-only document attached directly to the page body.
 */
export function PrintSchedule( {
	schedule,
	onClose,
}: {
	schedule: PrintScheduleData;
	onClose: () => void;
} ) {
	useLayoutEffect( () => {
		document.body.classList.add( 'rrze-appointment-printing' );
		window.addEventListener( 'afterprint', onClose );
		window.addEventListener( 'pagehide', onClose );
		return () => {
			document.body.classList.remove( 'rrze-appointment-printing' );
			window.removeEventListener( 'afterprint', onClose );
			window.removeEventListener( 'pagehide', onClose );
		};
	}, [ onClose ] );

	return createPortal(
		<article className="rrze-appointment-print">
			<h1>{ __( 'Appointments', 'rrze-appointment' ) }</h1>
			<p>
				{ [ schedule.period, schedule.hostName ]
					.filter( Boolean )
					.join( ' · ' ) }
			</p>
			{ Array.from( groupByDay( schedule.rows ), ( [ date, day ] ) => (
				<section
					key={ date }
					aria-labelledby={ `rrze-print-${ date }-0-date` }
				>
					{ Array.from( day.sessions, ( [ title, rows ], index ) => {
						const groupId = `rrze-print-${ date }-${ index }`;
						const DateLabel = index === 0 ? 'h2' : 'p';
						return (
							<table
								key={ title }
								aria-labelledby={ `${ groupId }-date ${ groupId }-title` }
							>
								<thead>
									<tr>
										<td
											colSpan={
												schedule.showNames ? 3 : 1
											}
										>
											<DateLabel
												id={ `${ groupId }-date` }
											>
												<time dateTime={ date }>
													{ day.label }
												</time>
											</DateLabel>
											<h3 id={ `${ groupId }-title` }>
												{ title }
											</h3>
										</td>
									</tr>
									<tr>
										<th scope="col">
											{ __( 'Time', 'rrze-appointment' ) }
										</th>
										{ schedule.showNames && (
											<>
												<th scope="col">
													{ __(
														'Appointment host',
														'rrze-appointment'
													) }
												</th>
												<th scope="col">
													{ __(
														'Booker',
														'rrze-appointment'
													) }
												</th>
											</>
										) }
									</tr>
								</thead>
								<tbody>
									{ rows.map( ( row ) => (
										<tr key={ row.time }>
											<td>
												{ row.time.replace(
													'-',
													' – '
												) }
											</td>
											{ schedule.showNames && (
												<>
													<td>
														{ row.personName ||
															'—' }
													</td>
													<td>
														{ row.bookerName ||
															'—' }
													</td>
												</>
											) }
										</tr>
									) ) }
								</tbody>
							</table>
						);
					} ) }
				</section>
			) ) }
		</article>,
		document.body
	);
}
