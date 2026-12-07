import {
	Button,
	Modal,
	Notice,
	SelectControl,
	TextControl,
} from '@wordpress/components';
import { flushSync, useEffect, useRef, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { isAccessError, loadPrintBookings, requestErrorMessage } from './api';
import { PrintSchedule, type PrintScheduleData } from './print-schedule';
import type {
	AdminConfig,
	PrintBooking,
	PrintPeriod,
	PrintResponse,
} from './types';

interface PrintModalProps {
	config: AdminConfig;
	hasPastView: boolean;
	onClose: () => void;
	onAccessError: ( error: unknown ) => void;
}

/**
 * Lists named hosts, distinguishing namesakes using a visible appointment.
 *
 * @param result Printable rows returned for the requested period.
 * @return Alphabetical choices for the host selector.
 */
function hostOptions( result: PrintResponse ) {
	if ( result.sensitiveMode ) {
		return [];
	}
	const hosts = new Map< string, PrintBooking >();
	const names = new Set< string >();
	const namesakes = new Set< string >();
	for ( const row of result.items ) {
		if ( ! row.hostKey || ! row.personName || hosts.has( row.hostKey ) ) {
			continue;
		}
		hosts.set( row.hostKey, row );
		if ( names.has( row.personName ) ) {
			namesakes.add( row.personName );
		}
		names.add( row.personName );
	}
	return Array.from( hosts, ( [ value, row ] ) => ( {
		value,
		label: namesakes.has( row.personName )
			? [ row.personName, row.title, row.dateLabel, row.time ].join(
					' · '
			  )
			: row.personName,
	} ) ).sort( ( first, second ) =>
		first.label.localeCompare(
			second.label,
			document.documentElement.lang || undefined
		)
	);
}

/**
 * Lets staff choose a date range and a host before starting the browser print dialog.
 *
 * @param props               Dialog configuration and access handling.
 * @param props.config        Authenticated REST configuration supplied by WordPress.
 * @param props.hasPastView   Whether the booking list allows access to retained history.
 * @param props.onClose       Discards the dialog and its transient data.
 * @param props.onAccessError Clears the management screen after a denied request.
 * @return Period and host selection, with a temporary sheet during printing.
 */
export function PrintBookingsModal( {
	config,
	hasPastView,
	onClose,
	onAccessError,
}: PrintModalProps ) {
	const [ period, setPeriod ] = useState< PrintPeriod >( 'today' );
	const [ days, setDays ] = useState( '7' );
	const [ host, setHost ] = useState( '' );
	const [ hosts, setHosts ] = useState< ReturnType< typeof hostOptions > >(
		[]
	);
	const [ historyAvailable, setHistoryAvailable ] = useState( hasPastView );
	const [ loading, setLoading ] = useState( true );
	const [ empty, setEmpty ] = useState( false );
	const [ printing, setPrinting ] = useState( false );
	const [ error, setError ] = useState( '' );
	const [ schedule, setSchedule ] = useState< PrintScheduleData | null >(
		null
	);
	const printRequest = useRef< AbortController | null >( null );
	const dayCount = period === 'days' ? Number( days ) : 1;
	const valid =
		period !== 'days' ||
		( /^\d+$/.test( days ) &&
			Number.isSafeInteger( dayCount ) &&
			dayCount > 0 );
	const periods: { value: PrintPeriod; label: string }[] = [
		{ value: 'today', label: __( 'Today only', 'rrze-appointment' ) },
		{ value: 'days', label: __( 'Next several days', 'rrze-appointment' ) },
		{
			value: 'current',
			label: __( 'All upcoming appointments', 'rrze-appointment' ),
		},
	];
	if ( historyAvailable ) {
		periods.push(
			{
				value: 'past',
				label: __( 'All past appointments', 'rrze-appointment' ),
			},
			{
				value: 'all',
				label: __( 'All appointments', 'rrze-appointment' ),
			}
		);
	}

	useEffect( () => {
		const request = new AbortController();
		setHosts( [] );
		setHost( '' );
		setError( '' );
		setEmpty( false );
		setLoading( valid );
		if ( valid ) {
			loadPrintBookings( config, period, dayCount, request.signal )
				.then( ( result ) => {
					if ( ! request.signal.aborted ) {
						setHosts( hostOptions( result ) );
						setEmpty( ! result.items.length );
						setHistoryAvailable( result.hasPastView );
						if (
							! result.hasPastView &&
							( period === 'past' || period === 'all' )
						) {
							setPeriod( 'today' );
						}
					}
				} )
				.catch( ( failure: unknown ) => {
					if ( request.signal.aborted ) {
						return;
					}
					if ( isAccessError( failure ) ) {
						onAccessError( failure );
					} else {
						setError( requestErrorMessage( failure ) );
					}
				} )
				.finally( () => {
					if ( ! request.signal.aborted ) {
						setLoading( false );
					}
				} );
		}
		return () => {
			request.abort();
			printRequest.current?.abort();
		};
	}, [ config, period, dayCount, valid, onAccessError ] );

	/**
	 * Rechecks the selected period, role and privacy mode immediately before printing.
	 * Closing the modal discards in-flight responses and the rendered paper layout.
	 *
	 * @return Resolves after the browser print dialog opens or a failure is reported.
	 */
	async function print(): Promise< void > {
		if ( ! valid || loading || printRequest.current || schedule ) {
			return;
		}
		const request = new AbortController();
		printRequest.current = request;
		setPrinting( true );
		setError( '' );
		try {
			const fresh = await loadPrintBookings(
				config,
				period,
				dayCount,
				request.signal
			);
			if ( request.signal.aborted ) {
				return;
			}
			setHistoryAvailable( fresh.hasPastView );
			setHosts( hostOptions( fresh ) );
			setEmpty( ! fresh.items.length );
			if (
				! fresh.hasPastView &&
				( period === 'past' || period === 'all' )
			) {
				setPeriod( 'today' );
				return;
			}
			const rows = host
				? fresh.items.filter(
						( row ) => ! fresh.sensitiveMode && row.hostKey === host
				  )
				: fresh.items;
			if ( ! rows.length ) {
				setHost( '' );
				setError(
					__(
						'No appointments match this selection.',
						'rrze-appointment'
					)
				);
				return;
			}
			const labelPeriod =
				period === 'days' && dayCount === 1 ? 'today' : period;
			const periodLabel =
				labelPeriod === 'days'
					? sprintf(
							/* translators: %d: number of calendar days, including today. */
							__(
								'Next %d days, including today',
								'rrze-appointment'
							),
							dayCount
					  )
					: periods.find(
							( option ) => option.value === labelPeriod
					  )!.label;
			// The native dialog snapshots the committed DOM.
			flushSync( () =>
				setSchedule( {
					rows,
					showNames: ! fresh.sensitiveMode,
					period: periodLabel,
					hostName: host ? rows[ 0 ].personName : '',
				} )
			);
			window.print();
		} catch ( failure ) {
			if ( request.signal.aborted ) {
				return;
			}
			setSchedule( null );
			if ( isAccessError( failure ) ) {
				onAccessError( failure );
			} else {
				setError( requestErrorMessage( failure ) );
			}
		} finally {
			printRequest.current = null;
			if ( ! request.signal.aborted ) {
				setPrinting( false );
			}
		}
	}

	return (
		<>
			<Modal
				title={ __( 'Print appointments', 'rrze-appointment' ) }
				onRequestClose={ onClose }
			>
				<form
					className="rrze-appointment-print-form"
					onSubmit={ ( event ) => {
						event.preventDefault();
						void print();
					} }
				>
					<SelectControl
						label={ __( 'Period', 'rrze-appointment' ) }
						options={ periods }
						value={ period }
						onChange={ ( value ) =>
							setPeriod( value as PrintPeriod )
						}
						disabled={ printing || !! schedule }
						__next40pxDefaultSize
						__nextHasNoMarginBottom
					/>
					{ period === 'days' && (
						<TextControl
							type="number"
							step={ 1 }
							min="1"
							required
							label={ __(
								'Number of days, including today',
								'rrze-appointment'
							) }
							value={ days }
							onChange={ setDays }
							disabled={ printing || !! schedule }
							__next40pxDefaultSize
							__nextHasNoMarginBottom
						/>
					) }
					{ hosts.length > 0 && (
						<SelectControl
							label={ __(
								'Appointment host',
								'rrze-appointment'
							) }
							options={ [
								{
									value: '',
									label: __(
										'All appointment hosts',
										'rrze-appointment'
									),
								},
								...hosts,
							] }
							value={ host }
							onChange={ setHost }
							disabled={ printing || !! schedule }
							__next40pxDefaultSize
							__nextHasNoMarginBottom
						/>
					) }
					{ loading && (
						<p role="status">
							{ __(
								'Loading appointments…',
								'rrze-appointment'
							) }
						</p>
					) }
					{ empty && ! error && (
						<p role="status">
							{ __(
								'No appointments match this selection.',
								'rrze-appointment'
							) }
						</p>
					) }
					{ error && (
						<Notice status="error" isDismissible={ false }>
							{ error }
						</Notice>
					) }
					<div className="rrze-appointment-admin-cancel__actions">
						<Button variant="tertiary" onClick={ onClose }>
							{ __( 'Close', 'rrze-appointment' ) }
						</Button>
						<Button
							type="submit"
							variant="primary"
							disabled={
								! valid ||
								loading ||
								empty ||
								printing ||
								!! schedule
							}
							isBusy={ printing }
						>
							{ __( 'Print', 'rrze-appointment' ) }
						</Button>
					</div>
				</form>
			</Modal>
			{ schedule && (
				<PrintSchedule schedule={ schedule } onClose={ onClose } />
			) }
		</>
	);
}
