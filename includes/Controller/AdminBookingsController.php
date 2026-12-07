<?php

namespace RRZE\Appointment\Controller;

use RRZE\Appointment\Admin\AppointmentPermissions;
use RRZE\Appointment\Booking\Bookings;
use RRZE\Appointment\Configuration\PluginSettings;

defined('ABSPATH') || exit;

/** Authenticated data and actions for the appointment management screen. */
final class AdminBookingsController
{
    public const REST_NAMESPACE = 'rrze/v2/appointment';
    public const ROUTE = '/bookings';
    private const PRINT_PERIODS = ['today', 'days', 'current', 'past', 'all'];

    /** Registers the authenticated list, browser print data and cancellation endpoints. */
    public function registerRoutes(): void
    {
        register_rest_route(self::REST_NAMESPACE, self::ROUTE, [
            'methods' => 'GET',
            'callback' => [$this, 'getBookings'],
            'permission_callback' => [$this, 'allowRequest'],
            'args' => [
                'view' => ['type' => 'string', 'enum' => ['current', 'past'], 'default' => 'current'],
            ],
        ]);
        register_rest_route(self::REST_NAMESPACE, self::ROUTE . '/cancel', [
            'methods' => 'POST',
            'callback' => [$this, 'cancelBooking'],
            'permission_callback' => [$this, 'allowCancellation'],
            'args' => [
                'slot' => ['type' => 'string', 'required' => true],
                'reason' => [
                    'type' => 'string',
                    'default' => '',
                    'maxLength' => Bookings::MAX_CANCELLATION_REASON_LENGTH,
                    'sanitize_callback' => 'sanitize_textarea_field',
                ],
            ],
        ]);
        register_rest_route(self::REST_NAMESPACE, self::ROUTE . '/print', [
            'methods' => 'GET',
            'callback' => [$this, 'getPrintBookings'],
            'permission_callback' => [$this, 'allowRequest'],
            'args' => [
                'period' => ['type' => 'string', 'enum' => self::PRINT_PERIODS, 'required' => true],
                'days' => ['type' => 'integer', 'minimum' => 1],
            ],
        ]);
    }

    /** Requires the same site-specific permission as the page and a REST nonce. */
    public function allowRequest(\WP_REST_Request $request): bool|\WP_Error
    {
        if (!wp_verify_nonce($request->get_header('X-WP-Nonce'), 'wp_rest')) {
            return new \WP_Error(
                'rrze_appointment_invalid_nonce',
                __('Your session has expired. Reload the page and try again.', 'rrze-appointment'),
                ['status' => 403]
            );
        }
        return AppointmentPermissions::dataAccess();
    }

    /**
     * Checks cancellation rights before accessing a booking or sending notifications.
     *
     * @param \WP_REST_Request $request Incoming administrative cancellation.
     * @return true|\WP_Error Authorization or a data-free denial.
     */
    public function allowCancellation(\WP_REST_Request $request): true|\WP_Error
    {
        $access = $this->allowRequest($request);
        if (is_wp_error($access)) {
            return $access;
        }
        return AppointmentPermissions::canCancel() ? true : new \WP_Error(
            'rrze_appointment_cancel_forbidden',
            __('Your appointment access allows viewing only.', 'rrze-appointment'),
            ['status' => 403]
        );
    }

    /** Returns only authorized display fields, with a safe failure response. */
    public function getBookings(\WP_REST_Request $request): \WP_REST_Response|\WP_Error
    {
        $permission = $this->allowRequest($request);
        if (is_wp_error($permission)) {
            return $permission;
        }

        try {
            $canViewPast = AppointmentPermissions::canViewPast();
            if ($request->get_param('view') === 'past' && !$canViewPast) {
                return $this->pastForbidden();
            }
            $hasPastView = $canViewPast && (int) PluginSettings::get('retention_days') > 0;
            $view = $hasPastView && $request->get_param('view') === 'past' ? 'past' : 'current';
            $expiresInSeconds = null;
            $items = array_map(static function (array $booking): array {
                // Do not expose template IDs, tokens or unmasked stored metadata.
                return [
                    'id' => $booking['slot'],
                    ...self::displayFields($booking),
                    'bookerEmail' => (string) $booking['booker_email'],
                    'anonymized' => $booking['admin_anonymized'],
                ];
            }, Bookings::getAll(['view' => $view], null, $expiresInSeconds));

            return $this->response([
                'items' => $items,
                'view' => $view,
                'hasPastView' => $hasPastView,
                ...(!$canViewPast && $expiresInSeconds !== null ? ['expiresInSeconds' => $expiresInSeconds] : []),
                'canCancel' => AppointmentPermissions::canCancel(),
                'sensitiveMode' => (bool) PluginSettings::get('sensitive_mode_enabled'),
                'cancellationReasonEnabled' => (bool) PluginSettings::get('cancellation_reason_enabled'),
            ]);
        } catch (\Throwable) {
            return $this->loadFailed();
        }
    }

    /**
     * Supplies printable rows for a single authorized period across every page of the overview.
     *
     * @param \WP_REST_Request $request One period and, for the days period, its length including today.
     * @return \WP_REST_Response|\WP_Error Printable data, current visibility or a data-free error.
     */
    public function getPrintBookings(\WP_REST_Request $request): \WP_REST_Response|\WP_Error
    {
        $access = $this->allowRequest($request);
        if (is_wp_error($access)) {
            return $access;
        }
        try {
            $period = $request->get_param('period');
            $days = $request->get_param('days');
            $validDays = (is_string($days) || is_int($days)) && ctype_digit((string) $days) && (int) $days > 0;
            if (!in_array($period, self::PRINT_PERIODS, true) || ($period === 'days' ? !$validDays : $days !== null)) {
                return new \WP_Error('rrze_appointment_invalid_print_period',
                    __('Select a print period and enter a positive whole number for a day range.', 'rrze-appointment'), ['status' => 400]);
            }
            $canViewPast = AppointmentPermissions::canViewPast();
            if (!$canViewPast && in_array($period, ['past', 'all'], true)) {
                return $this->pastForbidden();
            }
            $hasPastView = $canViewPast && (int) PluginSettings::get('retention_days') > 0;
            $filter = ['view' => match ($period) {
                'current', 'past' => $period,
                default => $hasPastView ? 'all' : 'current',
            }];
            $now = current_datetime();
            if ($period === 'today' || $period === 'days') {
                $filter['date_from'] = $now->format('Y-m-d');
                // Stored dates have four-digit years. A longer range already includes every possible booking.
                $daysAhead = $period === 'today' ? 0 : min((int) $days - 1, $now->diff($now->setDate(9999, 12, 31))->days);
                $filter['date_to'] = $now->modify("+{$daysAhead} days")->format('Y-m-d');
            }
            return $this->response([
                'items' => array_map([self::class, 'printFields'], Bookings::getAll($filter, $now)),
                'sensitiveMode' => (bool) PluginSettings::get('sensitive_mode_enabled'),
                'hasPastView' => $hasPastView,
            ]);
        } catch (\Throwable) {
            return $this->loadFailed();
        }
    }

    /**
     * Selects date, time, title and names from the already masked booking query.
     *
     * @param array<string, mixed> $booking A booking returned by Bookings::getAll().
     * @return array<string, string> Fields used on screen and on paper.
     */
    private static function displayFields(#[\SensitiveParameter] array $booking): array
    {
        return [
            'date' => $booking['date'],
            'dateLabel' => date_i18n(get_option('date_format'), strtotime($booking['date'])),
            'time' => $booking['time'],
            'title' => (string) $booking['title'],
            'personName' => (string) $booking['person_name'],
            'bookerName' => (string) $booking['booker_name'],
        ];
    }

    /**
     * Provides a site-specific, opaque group key without disclosing a host ID or email on paper.
     * Manually configured hosts can share a name or an office mailbox, so both identify the group.
     *
     * @param array<string, mixed> $booking A booking returned by Bookings::getAll().
     * @return array<string, string> Minimal printable fields and a group key, empty for an unassigned host.
     */
    private static function printFields(#[\SensitiveParameter] array $booking): array
    {
        $fields = self::displayFields($booking);
        $fields['hostKey'] = '';
        if ($booking['admin_anonymized']) {
            return $fields;
        }
        // Legacy names may contain the contact address used as a fallback in the management table.
        foreach (['personName', 'bookerName'] as $name) {
            if (str_contains($fields[$name], '@') || $fields[$name] === '–') {
                $fields[$name] = '';
            }
        }
        if ($fields['personName'] !== '') {
            $identity = $booking['person_id'] > 0
                ? 'id:' . $booking['person_id']
                : 'manual:' . $fields['personName'] . "\0" . $booking['person_email'];
            $fields['hostKey'] = hash_hmac('sha256', "rrze-appointment-print-host\0" . get_current_blog_id() . "\0" . $identity, wp_salt('nonce'));
        }
        return $fields;
    }

    /** Returns an authorization error for a request that explicitly includes historical appointments. */
    private function pastForbidden(): \WP_Error
    {
        return new \WP_Error('rrze_appointment_past_forbidden',
            __('Your appointment access allows upcoming appointments only.', 'rrze-appointment'), ['status' => 403]);
    }

    /** Returns the same data-free error for storage and presentation failures on either read endpoint. */
    private function loadFailed(): \WP_Error
    {
        return new \WP_Error('rrze_appointment_load_failed',
            __('Appointments could not be loaded. Please try again.', 'rrze-appointment'), ['status' => 500]);
    }

    /** Cancels an authorized booking without exposing internal exception details. */
    public function cancelBooking(\WP_REST_Request $request): \WP_REST_Response|\WP_Error
    {
        $permission = $this->allowCancellation($request);
        if (is_wp_error($permission)) {
            return $permission;
        }

        try {
            $slot = $request->get_param('slot');
            if (!is_string($slot) || !in_array($slot, array_column(Bookings::getAll(), 'slot'), true)) {
                return new \WP_Error(
                    'rrze_appointment_not_cancellable',
                    __('This appointment has ended or is no longer booked. Refresh the list.', 'rrze-appointment'),
                    ['status' => 409]
                );
            }
            $reason = (bool) PluginSettings::get('cancellation_reason_enabled')
                ? sanitize_textarea_field((string) $request->get_param('reason'))
                : '';
            if (!Bookings::cancel($slot, $reason)) {
                return new \WP_Error(
                    'rrze_appointment_not_found',
                    __('This appointment is no longer booked. Refresh the list.', 'rrze-appointment'),
                    ['status' => 409]
                );
            }
            return $this->response([
                'message' => __('Booking cancelled and cancellation emails sent.', 'rrze-appointment'),
            ]);
        } catch (\Throwable $exception) {
            return new \WP_Error(
                'rrze_appointment_cancel_failed',
                __('The booking could not be cancelled. Refresh the list and try again.', 'rrze-appointment'),
                ['status' => 500]
            );
        }
    }

    /**
     * Returns a successful management response with private, non-cacheable booking data.
     *
     * @param array<string, mixed> $data Payload for the booking list or cancellation response.
     */
    private function response(#[\SensitiveParameter] array $data): \WP_REST_Response
    {
        return new \WP_REST_Response($data, 200, ['Cache-Control' => 'private, no-store']);
    }
}
