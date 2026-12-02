import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

type BookingsResult = {
	bookings: Array< Record< string, unknown > >;
	sensitiveBooking: Record< string, unknown >;
	persons: Record< string, string >;
	allDetailsHidden: boolean;
	personsWhileSensitive: Record< string, string >;
	removed: number;
	remainingSlots: string[];
	remainingMetaKeys: string[];
	cancelTokenKeys: string[];
	pendingTokenKeys: string[];
	clearedHooks: string[];
};

const runBookingsScenario = (): BookingsResult => {
	const bookingsPath = resolve(
		process.cwd(),
		'includes/Booking/Bookings.php'
	);
	const php = `
		namespace RRZE\\Appointment {
			defined('ABSPATH') || define('ABSPATH', __DIR__);
            require_once getcwd() . '/includes/AppointmentException.php';
		}
		namespace RRZE\\Appointment\\Notification {
			class Reminder {
				public const CRON_HOOK = 'rrze_appointment_send_reminder';
			}
		}
		namespace RRZE\\Appointment\\Booking {
			class TokenManager {
				public const CANCEL_OPTION = 'cancel_tokens';
				public const PENDING_OPTION = 'pending_tokens';
				public const PENDING_EXPIRY_HOOK = 'rrze_appointment_expire_pending';
			}
		}
		namespace RRZE\\Appointment\\Configuration {
			class PluginSettings {
				public static bool $sensitiveModeEnabled = false;
				public static function get( string $key ) {
					return $key === 'sensitive_mode_enabled'
						? self::$sensitiveModeEnabled
						: null;
				}
			}
		}
		namespace {
			defined('ABSPATH') || define( 'ABSPATH', __DIR__ );
			require_once getcwd() . '/tests/fixtures/legacy-booking-storage.php';
			require_once getcwd() . '/includes/Booking/BookingLimit.php';
			define( 'MINUTE_IN_SECONDS', 60 );
			$GLOBALS['options'] = [
				'rrze_appointment_booked_slots' => [
					'2026-08-22 11:00-11:30',
					'2026-08-19 09:00-09:30',
					'2026-08-21 10:00-10:30',
					'2026-08-23 12:00-12:30',
				],
				'rrze_appointment_booked_slots_meta' => [
					'2026-08-19 09:00-09:30' => [ 'title' => 'Past', 'person_id' => 1 ],
					'2026-08-21 10:00-10:30' => [
						'title' => 'First',
						'person_id' => 1,
						'person_name' => 'Host One',
						'booker_name' => 'Booker',
						'booker_email' => 'booker@example.test',
					],
					'2026-08-22 11:00-11:30' => [
						'title' => 'Second',
						'person_id' => 2,
						'person_name' => 'Host Two',
					],
					'2026-08-23 12:00-12:30' => [
						'title' => 'Sensitive topic',
						'location' => 'Private room',
						'person_id' => 3,
						'person_name' => 'Host Three',
						'booker_name' => 'Private Booker',
						'booker_email' => 'private@example.test',
						'admin_anonymized' => true,
					],
				],
				'cancel_tokens' => [
					'past-cancel' => [ 'slot' => '2026-08-19 09:00-09:30' ],
					'future-cancel' => [ 'slot' => '2026-08-21 10:00-10:30' ],
				],
				'pending_tokens' => [
					'past-pending' => [ 'slot' => '2026-08-19 09:00-09:30' ],
					'future-pending' => [ 'slot' => '2026-08-21 10:00-10:30' ],
				],
			];
			$GLOBALS['cleared_hooks'] = [];
			function get_option( $key, $default = false ) {
				return $GLOBALS['options'][ $key ] ?? $default;
			}
			function update_option( $key, $value, $autoload = null ) {
				$GLOBALS['options'][ $key ] = $value;
				return true;
			}
			function delete_option( $key ) {
				unset( $GLOBALS['options'][ $key ] );
				return true;
			}
			function wp_clear_scheduled_hook( $hook, $args ) {
				$GLOBALS['cleared_hooks'][] = $hook . ':' . $args[0];
			}
			function current_datetime() {
				return new DateTimeImmutable( '2026-08-20 12:00', new DateTimeZone( 'UTC' ) );
			}
			function current_time( $type ) {
				return $type === 'timestamp'
					? ( new DateTimeImmutable( '2026-08-20 12:00', new DateTimeZone( 'UTC' ) ) )->getTimestamp()
					: '2026-08-20';
			}
			function wp_timezone() {
				return new DateTimeZone( 'UTC' );
			}
			function sanitize_email( $value ) {
				return filter_var( $value, FILTER_SANITIZE_EMAIL );
			}
			function get_post_meta( $postId, $key, $single ) {
				return '';
			}
			function get_the_title( $postId ) {
				return '';
			}
			require ${ JSON.stringify( bookingsPath ) };
			$bookings = \\RRZE\\Appointment\\Booking\\Bookings::getAll( [
				'date_from' => '2026-08-21',
				'date_to' => '2026-08-21',
				'person_id' => 1,
			] );
			$allBookings = \\RRZE\\Appointment\\Booking\\Bookings::getAll();
			$sensitiveBooking = array_values( array_filter(
				$allBookings,
				static fn( array $booking ): bool => $booking['slot'] === '2026-08-23 12:00-12:30'
			) )[0] ?? [];
			$persons = \\RRZE\\Appointment\\Booking\\Bookings::getPersonsFromBookings();
			\\RRZE\\Appointment\\Configuration\\PluginSettings::$sensitiveModeEnabled = true;
			$hiddenBookings = \\RRZE\\Appointment\\Booking\\Bookings::getAll();
			$allDetailsHidden = count( array_filter(
				$hiddenBookings,
				static fn( array $booking ): bool => empty( $booking['admin_anonymized'] )
			) ) === 0;
			$personsWhileSensitive = \\RRZE\\Appointment\\Booking\\Bookings::getPersonsFromBookings();
			\\RRZE\\Appointment\\Configuration\\PluginSettings::$sensitiveModeEnabled = false;
			$removed = \\RRZE\\Appointment\\Booking\\Bookings::cleanupExpired( 0 );
			echo json_encode( [
				'bookings' => $bookings,
				'sensitiveBooking' => $sensitiveBooking,
				'persons' => $persons,
				'allDetailsHidden' => $allDetailsHidden,
				'personsWhileSensitive' => $personsWhileSensitive,
				'removed' => $removed,
				'remainingSlots' => get_option( 'rrze_appointment_booked_slots', [] ),
				'remainingMetaKeys' => array_keys( get_option( 'rrze_appointment_booked_slots_meta', [] ) ),
				'cancelTokenKeys' => array_keys( get_option( 'cancel_tokens', [] ) ),
				'pendingTokenKeys' => array_keys( get_option( 'pending_tokens', [] ) ),
				'clearedHooks' => $GLOBALS['cleared_hooks'],
			] );
		}
	`;

	return JSON.parse(
		execFileSync( 'php', [ '-r', php ], { encoding: 'utf8' } )
	) as BookingsResult;
};

describe( 'bookings persistence', () => {
	it( 'filters future bookings and removes all state for expired slots', () => {
		const result = runBookingsScenario();

		expect( result.bookings ).toHaveLength( 1 );
		expect( result.bookings[ 0 ] ).toMatchObject( {
			slot: '2026-08-21 10:00-10:30',
			date: '2026-08-21',
			time: '10:00-10:30',
			person_id: 1,
			person_name: 'Host One',
		} );
		expect( result.removed ).toBe( 1 );
		expect( result.remainingSlots ).toEqual( [
			'2026-08-22 11:00-11:30',
			'2026-08-21 10:00-10:30',
			'2026-08-23 12:00-12:30',
		] );
		expect( result.remainingMetaKeys ).not.toContain(
			'2026-08-19 09:00-09:30'
		);
		expect( result.cancelTokenKeys ).toEqual( [ 'future-cancel' ] );
		expect( result.pendingTokenKeys ).toEqual( [ 'future-pending' ] );
		expect( result.clearedHooks ).toEqual(
			expect.arrayContaining( [
				'rrze_appointment_send_reminder:2026-08-19 09:00-09:30',
				'rrze_appointment_expire_pending:past-pending',
			] )
		);
	} );

	it( 'permanently masks sensitive records while preserving normal records', () => {
		const result = runBookingsScenario();

		expect( result.sensitiveBooking ).toMatchObject( {
			slot: '2026-08-23 12:00-12:30',
			date: '2026-08-23',
			time: '12:00-12:30',
			title: 'Sensitive topic',
			location: '',
			person_id: 0,
			person_name: '',
			booker_name: '',
			booker_email: '',
			admin_anonymized: true,
		} );
		expect( result.persons ).toEqual( {
			1: 'Person #1',
			2: 'Host Two',
		} );
		expect( result.allDetailsHidden ).toBe( true );
		expect( result.personsWhileSensitive ).toEqual( [] );
	} );
} );
