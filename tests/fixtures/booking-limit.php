<?php

use RRZE\Appointment\AppointmentException;
use RRZE\Appointment\Booking\AppointmentBlock;
use RRZE\Appointment\Booking\Bookings;
use RRZE\Appointment\Booking\TokenManager;
use RRZE\Appointment\Controller\BookingOpeningController;
use RRZE\Appointment\Controller\BookingRequestController;
use RRZE\Appointment\Controller\ConfirmationController;
use RRZE\Appointment\Notification\BookingOpeningNotifier;
use RRZE\Appointment\Presentation\PublicPageRenderer;
use RRZE\Appointment\Storage\BookingStorage;

if (PHP_SAPI !== 'cli') {
    exit;
}
require __DIR__ . '/booking-limit-wordpress.php';

/**
 * Submits a public request using the fingerprint of the selected published block.
 *
 * @param array<string,mixed> $attributes Saved attributes for this offer.
 * @param array<string,mixed> $step Slot, submitted email and requested operation.
 * @return array{success:bool,message:string,redirectUrl?:string} Public result, including domain errors.
 */
function submitQuotaRequest(array $attributes, array $step): array {
    $_POST = [
        'post_id' => (string) ($step['page'] ?? 42), 'block_id' => AppointmentBlock::fingerprint($attributes),
        'slot' => $step['slot'], 'nonce' => 'test-nonce', 'booker_name' => 'Visitor',
        'booker_email' => $step['email'] ?? 'lea@example.test',
    ];
    try {
        if ($step['action'] === 'subscribe') {
            (new BookingOpeningController(new PublicPageRenderer()))->handleSubscription();
        } else {
            (new BookingRequestController())->handleRequest();
        }
    } catch (AjaxResult $result) {
        $outcome = ['success' => $result->success, 'message' => $result->data['message'] ?? $result->data];
        if (isset($result->data['redirectUrl'])) {
            $outcome['redirectUrl'] = $result->data['redirectUrl'];
        }
        return $outcome;
    }
    throw new LogicException('Booking controller returned without a JSON response.');
}

/**
 * Looks up the token for a specific slot to drive the real public confirmation or opening action.
 *
 * @param string $option Logical store containing the expected token.
 * @param string $slot Slot reserved or subscribed to in an earlier step.
 */
function quotaToken(string $option, string $slot): string {
    foreach (BookingStorage::get($option) as $token => $entry) {
        if (($entry['slot'] ?? $entry['requested_slot'] ?? null) === $slot) {
            return $token;
        }
    }
    throw new LogicException("Missing fixture token for $slot.");
}

/**
 * Finds the subscription selected by the controller when multiple offers share a slot.
 *
 * @param string $url Public status URL returned after subscribing.
 * @return string Opening token corresponding to that registration.
 */
function openingTokenForStatusUrl(string $url): string {
    foreach (BookingStorage::get(BookingOpeningNotifier::OPTION) as $token => $entry) {
        if (BookingOpeningNotifier::registrationUrl($entry['status_token']) === $url) {
            return $token;
        }
    }
    throw new LogicException('No subscription matches the returned status URL.');
}

$scenario = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$testNow = (new DateTimeImmutable('2026-12-20 09:00', wp_timezone()))->getTimestamp();
$options = ['date_format' => 'Y-m-d'];
$deliveries = [];
$wpdb = new RateLimitTestDatabase();
$page = new WP_Post();
$dates = [];
foreach ($scenario['steps'] as $step) {
    if (isset($step['slot'])) {
        $dates[] = substr($step['slot'], 0, 10);
    }
}
$base = [
    'title' => 'Consultation', 'personName' => 'Host', 'personEmail' => 'host@example.test',
    'selectedDates' => array_values(array_unique($dates)), 'startTime' => '00:00',
    'endTime' => '23:59', 'duration' => 30, 'disableSso' => $scenario['settings']['disableSso'] ?? true,
] + $scenario['settings'];
$blocks = [
    'original' => ['bookingLimitId' => '91864bb1-2b69-4f80-acd5-19699c33f940'] + $base,
    'other' => ['bookingLimitId' => '12045516-34d2-43e4-b876-49925c51ec00'] + $base,
];
/** Publishes the current offers either on one page or in a pattern shared by two pages. */
function publishQuotaOffers(array $blocks, bool $shared): void {
    $published = [];
    foreach ($blocks as $attributes) {
        $published[] = ['blockName' => 'rrze/appointment', 'attrs' => $attributes];
    }
    $GLOBALS['page']->post_content = wp_json_encode($shared
        ? [['blockName' => 'core/block', 'attrs' => ['ref' => 83]]] : $published);
    $GLOBALS['pattern']->post_content = wp_json_encode($published);
    $GLOBALS['secondPage']->post_content = $GLOBALS['page']->post_content;
}
$pattern = new WP_Post();
$pattern->ID = 83;
$pattern->post_type = 'wp_block';
$secondPage = new WP_Post();
$secondPage->ID = 43;
$shared = $scenario['settings']['shared'] ?? false;
publishQuotaOffers($blocks, $shared);
$results = [];
$openingTokens = [];
foreach ($scenario['steps'] as $step) {
    $block = $step['block'] ?? 'original';
    $slot = $step['slot'] ?? '';
    $ssoEmail = $step['ssoEmail'] ?? 'lea@example.test';
    $outcome = ['success' => true, 'message' => ''];
    switch ($step['action']) {
        case 'book':
        case 'subscribe':
            $outcome = submitQuotaRequest($blocks[$block], $step);
            if ($step['action'] === 'subscribe' && $outcome['success']) {
                $openingTokens[$block][$slot] = openingTokenForStatusUrl($outcome['redirectUrl']);
            }
            break;
        case 'edit':
            $blocks[$block] = array_replace($blocks[$block], $step['attributes']);
            publishQuotaOffers($blocks, $shared);
            break;
        case 'clock':
            $testNow = (new DateTimeImmutable($step['now'], wp_timezone()))->getTimestamp();
            break;
        case 'preview':
        case 'confirm':
            $_GET = ['rrze_appt_confirm' => quotaToken(TokenManager::PENDING_OPTION, $slot)];
            $_POST = ['rrze_appt_questions_nonce' => $step['nonce'] ?? 'test-nonce'];
            $_SERVER['REQUEST_METHOD'] = $step['action'] === 'preview' ? 'GET' : 'POST';
            try {
                (new ConfirmationController(new PublicPageRenderer()))->handleConfirmation();
            } catch (RuntimeException $error) {
                $outcome = ['success' => false, 'message' => $error->getMessage()];
            }
            break;
        case 'expireRequests':
            TokenManager::cleanupPendingState();
            break;
        case 'cancel':
            $outcome['success'] = Bookings::cancel($slot);
            break;
        case 'cancelPending':
            $outcome['success'] = TokenManager::deletePending(quotaToken(TokenManager::PENDING_OPTION, $slot)) !== null;
            break;
        case 'claim':
            try {
                $result = BookingOpeningNotifier::claim($openingTokens[$block][$slot]);
                $outcome = ['success' => !is_wp_error($result), 'message' => is_wp_error($result) ? $result->get_error_message() : ''];
            } catch (AppointmentException $error) {
                $outcome = ['success' => false, 'message' => $error->getMessage()];
            }
            break;
        case 'cleanup':
            $outcome['removed'] = Bookings::cleanupExpired(0);
            $outcome['retainsVisitorEmail'] = str_contains(serialize($options), 'lea@example.test');
            break;
        case 'legacyOpening':
            $entries = BookingStorage::get(BookingOpeningNotifier::OPTION);
            $openingToken = $openingTokens[$block][$slot];
            unset($entries[$openingToken]['meta']['booking_origin'], $entries[$openingToken]['meta']['opening_selector']);
            BookingStorage::set(BookingOpeningNotifier::OPTION, $entries);
            break;
        case 'legacy':
            // Historical booked metadata had no stable reference to the owning block.
            BookingStorage::setMany([
                Bookings::SLOTS_OPTION => [$slot],
                Bookings::META_OPTION => [$slot => ['booker_email' => 'lea@example.test', 'title' => $base['title'],
                    'post_link' => get_permalink($page)]],
            ]);
            break;
        default:
            throw new LogicException('Unknown fixture operation.');
    }
    $results[] = $outcome + [
        'pending' => TokenManager::getPendingSlots(), 'booked' => BookingStorage::get(Bookings::SLOTS_OPTION),
        'historyGroups' => count(BookingStorage::quotaHistory()),
        'cancelTokens' => count(BookingStorage::get(TokenManager::CANCEL_OPTION)),
        'subscriptions' => count(BookingStorage::get(BookingOpeningNotifier::OPTION)), 'deliveries' => count($deliveries),
    ];
}
echo json_encode($results, JSON_THROW_ON_ERROR);
