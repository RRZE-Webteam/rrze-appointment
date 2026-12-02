<?php

use RRZE\Appointment\Booking\AppointmentBlock;

if (PHP_SAPI !== 'cli') {
    exit;
}
require __DIR__ . '/booking-limit-wordpress.php';

/** Placeholder passed by WordPress to a dynamic block's render callback. */
class WP_Block {}

$page = new WP_Post();
$pattern = new WP_Post();
$pattern->ID = 83;
$pattern->post_type = 'wp_block';
$secondPage = new WP_Post();
$secondPage->ID = 43;
$testNow = (new DateTimeImmutable('2026-12-20 09:00', wp_timezone()))->getTimestamp();
$attributes = [
    'bookingLimit' => 1, 'bookingLimitId' => '91864bb1-2b69-4f80-acd5-19699c33f940',
    'selectedDates' => ['2026-12-28'], 'startTime' => '09:00', 'endTime' => '11:00',
    'duration' => 30, 'personName' => 'Host', 'personEmail' => 'host@example.test', 'disableSso' => true,
];
$block = ['blockName' => 'rrze/appointment', 'attrs' => $attributes];
$ref = ['blockName' => 'core/block', 'attrs' => ['ref' => $pattern->ID]];
$pattern->post_content = wp_json_encode([$block]);
$secondPage->post_content = wp_json_encode([$ref]);
$legacy = AppointmentBlock::fingerprint($attributes);

/** Renders the offer selector as the public template would in the current document. */
$renderOffer = static fn(): string => AppointmentBlock::renderedFingerprint($legacy, $page->ID);
$renderPattern = AppointmentBlock::trackPatternSource(['render_callback' => $renderOffer], 'core/block')['render_callback'];
$patternSelector = $renderPattern($ref['attrs'], '');
$copySelector = $renderOffer();

/** A query loop inside the synced pattern renders another post's own appointment. */
$renderPost = AppointmentBlock::trackPatternSource(['render_callback' => $renderOffer], 'core/post-content')['render_callback'];
/** Renders a post-content block inside a pattern, then returns its appointment selector. */
$renderQuery = static fn(): string => $renderPost([], '', new WP_Block());
$queryPattern = AppointmentBlock::trackPatternSource(['render_callback' => $renderQuery], 'core/block')['render_callback'];
$postSelector = $queryPattern($ref['attrs'], '', new WP_Block());

/**
 * Resolves the selected offer through the public booking path.
 *
 * @param int $pageId Page on which the visitor selected the slot.
 * @param string $selector Signed frontend selector.
 * @return int|null Owning offer's post ID, or null for a rejected selector.
 */
function resolveOfferSource(int $pageId, string $selector): ?int
{
    $context = AppointmentBlock::resolvePublished($pageId, $selector, '2026-12-28 09:00-09:30');
    return is_wp_error($context) ? null : $context['booking_origin']['post'];
}

$orders = [];
foreach ([[$ref, $block], [$block, $ref]] as $tree) {
    $page->post_content = wp_json_encode($tree);
    $orders[] = [
        'pattern' => resolveOfferSource($page->ID, $patternSelector),
        'copy' => resolveOfferSource($page->ID, $copySelector),
        'ambiguousLegacy' => resolveOfferSource($page->ID, $legacy),
    ];
}
echo wp_json_encode([
    'orders' => $orders,
    'samePatternElsewhere' => resolveOfferSource($secondPage->ID, $patternSelector),
    'unambiguousLegacy' => resolveOfferSource($secondPage->ID, $legacy),
    'copyAbsentFromSecondPage' => resolveOfferSource($secondPage->ID, $copySelector),
    'postContentInsidePattern' => resolveOfferSource($page->ID, $postSelector),
]);
