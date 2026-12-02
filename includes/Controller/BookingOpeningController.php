<?php

namespace RRZE\Appointment\Controller;

use RRZE\Appointment\Booking\AppointmentBlock;
use RRZE\Appointment\Booking\Bookings;
use RRZE\Appointment\Booking\GuestRequestLimiter;
use RRZE\Appointment\AppointmentException;
use RRZE\Appointment\Mail\EmailAddress;
use RRZE\Appointment\Notification\BookingOpeningNotifier;
use RRZE\Appointment\Presentation\PublicPageRenderer;
use RRZE\Appointment\Rights;
use RRZE\Appointment\Storage\BookingStorage;

defined('ABSPATH') || exit;

/**
 * Handles public subscriptions and secure links for advance-booking openings.
 */
final class BookingOpeningController
{
    private const BOOKING_NONCE_ACTION = 'rrze_appointment_book';
    private const BOOKING_NONCE_FIELD = 'nonce';
    private const CLAIM_QUERY_KEY = 'rrze_appt_opening';
    private const CLAIM_NONCE_FIELD = 'rrze_appt_opening_nonce';
    private const STATUS_QUERY_KEY = 'rrze_appt_opening_registered';

    private PublicPageRenderer $renderer;

    /**
     * Connects opening-notification requests to the public appointment pages.
     *
     * @param PublicPageRenderer $renderer Renderer for public status and error pages.
     */
    public function __construct(PublicPageRenderer $renderer)
    {
        $this->renderer = $renderer;
    }

    /**
     * Registers a visitor for an appointment whose booking window is not open.
     */
    public function handleSubscription(): void
    {
        try {
            check_ajax_referer(self::BOOKING_NONCE_ACTION, self::BOOKING_NONCE_FIELD);

            $request = $this->getRequestData();
            $context = $this->resolveSubscriptionContext($request);

            [$bookerEmail, $bookerName] = $this->resolveBooker($request, $context);
            $this->validateBooker($bookerEmail, $bookerName);
            $this->assertSlotIsAvailable($request['slot']);

            if (!empty($context['disable_sso'])) {
                $retryAfter = GuestRequestLimiter::consume($bookerEmail);
                if ($retryAfter > 0) {
                    header('Retry-After: ' . $retryAfter);
                    throw new AppointmentException(__('Too many requests. Please wait a few minutes and try again.', 'rrze-appointment'), 429);
                }
            }

            $meta = $this->buildSubscriptionMeta($context, $bookerEmail, $bookerName);
            $subscription = BookingOpeningNotifier::subscribe(
                $request['slot'],
                $meta,
                (int) $context['booking_opens_at'],
                (int) $context['booking_closes_at']
            );

            $response = [
                'message' => __('We will email you when this appointment opens for booking.', 'rrze-appointment'),
                'redirectUrl' => BookingOpeningNotifier::registrationUrl(
                    $subscription['statusToken']
                ),
            ];
        } catch (AppointmentException $exception) {
            wp_send_json_error($exception->getMessage(), in_array($exception->getCode(), [429, 500, 502], true) ? $exception->getCode() : 200);
        } catch (\Throwable $exception) {
            wp_send_json_error(AppointmentException::fromThrowable($exception)->getMessage(), 500);
        }
        wp_send_json_success($response);
    }

    /**
     * Previews an opening link and reserves the appointment on nonce-protected submission.
     */
    public function handleClaim(): void
    {
        try {
            $token = $this->getQueryToken(self::CLAIM_QUERY_KEY);
            if ($token === '') {
                return;
            }

            if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
                $entry = BookingOpeningNotifier::getClaimableSubscription($token);
                if (is_wp_error($entry)) {
                    $this->renderer->renderError($entry->get_error_message(), 410);
                    return;
                }
                $details = $this->renderer->getAppointmentDetails((string) $entry['slot'], $entry['meta'] ?? []);
                $this->renderer->renderOpeningClaim($token, $details);
                return;
            }
            if (!wp_verify_nonce($this->getPostValue(self::CLAIM_NONCE_FIELD), 'rrze_appointment_opening_claim_' . $token)) {
                $this->renderer->renderError(__('The form has expired. Please try again.', 'rrze-appointment'), 403);
                return;
            }
            $result = BookingOpeningNotifier::claim($token);
            if (is_wp_error($result)) {
                $this->renderer->renderError($result->get_error_message(), 410);
                return;
            }

            wp_safe_redirect($result, 303);
            exit;
        } catch (AppointmentException $exception) {
            if ($exception->getCode() === 409) {
                $entry = BookingOpeningNotifier::getClaimableSubscription($token);
                $url = is_array($entry) ? ($entry['meta']['post_link'] ?? '') : '';
                $this->renderer->renderError($exception->getMessage(), 409, $url);
                return;
            }
            wp_die(esc_html($exception->getMessage()), '', ['response' => 500]);
        } catch (\Throwable $exception) {
            wp_die(esc_html(AppointmentException::fromThrowable($exception)->getMessage()), '', ['response' => 500]);
        }
    }

    /**
     * Shows the public success page after a notification registration.
     */
    public function handleRegistrationStatus(): void
    {
        try {
            $token = $this->getQueryToken(self::STATUS_QUERY_KEY);
            if ($token === '') {
                return;
            }

            $entry = BookingOpeningNotifier::getSubscriptionByStatusToken($token);
            if (!$entry) {
                $this->renderer->renderError(
                    __('This booking notification link is invalid or has expired.', 'rrze-appointment'),
                    410
                );
            }

            $meta = is_array($entry['meta'] ?? null) ? $entry['meta'] : [];
            $this->renderer->renderOpeningNotificationSuccess(
                $this->renderer->getAppointmentDetails(
                    (string) ($entry['slot'] ?? ''),
                    $meta
                )
            );
        } catch (\Throwable $exception) {
            wp_die(esc_html(AppointmentException::fromThrowable($exception)->getMessage()), '', ['response' => 500]);
        }
    }

    /**
     * Reads the original email address and sanitizes the other request values.
     *
     * @return array{slot: string, postId: int, blockFingerprint: string, email: string, name: string}
     */
    private function getRequestData(): array
    {
        return [
            'slot' => sanitize_text_field($this->getPostValue('slot')),
            'postId' => absint($this->getPostValue('post_id')),
            'blockFingerprint' => sanitize_text_field($this->getPostValue('block_id')),
            'email' => $this->getPostValue('booker_email'),
            'name' => sanitize_text_field($this->getPostValue('booker_name')),
        ];
    }

    /**
     * Resolves and validates a published appointment for opening notification.
     *
     * @param array{slot: string, postId: int, blockFingerprint: string, email: string, name: string} $request
     * @return array<string, mixed>
     */
    private function resolveSubscriptionContext(#[\SensitiveParameter] array $request): array
    {
        if ($request['slot'] === '') {
            throw new AppointmentException(__('No appointment specified.', 'rrze-appointment'));
        }

        $context = AppointmentBlock::resolvePublished(
            $request['postId'],
            $request['blockFingerprint'],
            $request['slot'],
            true
        );
        if (is_wp_error($context)) {
            throw new AppointmentException($context->get_error_message());
        }
        if (empty($context['booking_not_open'])) {
            throw new AppointmentException(
                __('This appointment is already open for booking.', 'rrze-appointment')
            );
        }
        if ((int) $context['booking_opens_at'] >= (int) $context['booking_closes_at']) {
            throw new AppointmentException(
                __('This appointment has no valid booking period.', 'rrze-appointment')
            );
        }

        return $context;
    }

    /**
     * Uses the submitted guest identity when SSO is disabled, or the server's authenticated identity.
     *
     * @param array<string, mixed> $request Submitted guest name and raw email address.
     * @param array<string, mixed> $context Published appointment context including the SSO setting.
     * @return array{0: string, 1: string} Subscriber email address and name, in that order.
     * @throws AppointmentException When the guest email is invalid or the SSO identity lacks an authenticated address.
     */
    private function resolveBooker(#[\SensitiveParameter] array $request, #[\SensitiveParameter] array $context): array
    {
        if (!empty($context['disable_sso'])) {
            return [EmailAddress::validate($request['email']), $request['name']];
        }

        $serverBooker = Rights::get();
        $email = sanitize_email((string) ($serverBooker['bookerEmail'] ?? ''));
        $name = sanitize_text_field((string) ($serverBooker['bookerName'] ?? ''));
        if (empty($serverBooker['authenticated']) || $email === '') {
            throw new AppointmentException(__('No authenticated email address found.', 'rrze-appointment'));
        }

        return [$email, $name];
    }

    /**
     * Validates the required subscriber identity fields.
     */
    private function validateBooker(#[\SensitiveParameter] string $email, #[\SensitiveParameter] string $name): void
    {
        if ($email === '') {
            throw new AppointmentException(__('Please provide an email address.', 'rrze-appointment'));
        }
        if ($name === '') {
            throw new AppointmentException(__('Please provide your name.', 'rrze-appointment'));
        }
    }

    /**
     * Rejects slots that have already been booked.
     */
    private function assertSlotIsAvailable(#[\SensitiveParameter] string $slot): void
    {
        if (in_array($slot, BookingStorage::get(Bookings::SLOTS_OPTION), true)) {
            throw new AppointmentException(__('This appointment is no longer available.', 'rrze-appointment'));
        }
    }

    /**
     * Builds the narrow metadata persisted with an opening subscription.
     *
     * @param array<string, mixed> $context Published appointment context.
     * @return array<string, mixed>
     */
    private function buildSubscriptionMeta(
        #[\SensitiveParameter] array $context,
        #[\SensitiveParameter] string $bookerEmail,
        #[\SensitiveParameter] string $bookerName
    ): array {
        return [
            'title' => $context['title'],
            'location' => $context['location'],
            'person_id' => $context['person_id'],
            'person_name' => $context['person_name'],
            'person_email' => $context['person_email'],
            'booker_email' => $bookerEmail,
            'booker_name' => $bookerName,
            'booker_waitlist' => false,
            'waitlist_notified_slots' => [],
            'tpl_id' => $context['tpl_id'],
            'post_link' => $context['post_link'],
            'questions' => $context['questions'],
        ] + array_intersect_key($context, ['booking_origin' => true, 'opening_selector' => true]);
    }

    /**
     * Reads one scalar POST value and removes WordPress request slashes.
     */
    private function getPostValue(#[\SensitiveParameter] string $key): string
    {
        $value = wp_unslash($_POST[$key] ?? '');

        return is_string($value) ? $value : '';
    }

    /**
     * Reads and sanitizes a token from the query string.
     */
    private function getQueryToken(#[\SensitiveParameter] string $key): string
    {
        $value = wp_unslash($_GET[$key] ?? '');

        return is_string($value) ? sanitize_text_field($value) : '';
    }
}
