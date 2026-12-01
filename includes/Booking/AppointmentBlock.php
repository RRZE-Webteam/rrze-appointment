<?php

namespace RRZE\Appointment\Booking;

use RRZE\Appointment\AppointmentException;
use RRZE\Appointment\Mail\MailTemplatePost;

defined('ABSPATH') || exit;

/**
 * Resolves trusted appointment data from published block attributes.
 *
 * Client-supplied block data is used only to locate a matching published
 * block. All booking data returned by this class is read from that block and
 * validated again on the server.
 */
final class AppointmentBlock
{
    private const BLOCK_NAME = 'rrze/appointment';
    private const FINGERPRINT_PATTERN = '/^[a-f0-9]{64}$/';
    private const SLOT_PATTERN = '/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})-\d{2}:\d{2}$/';
    private const QUESTION_DATA_USE_MAX_LENGTH = 1000;

    /** Owning wp_block while WordPress is rendering a synced pattern. */
    private static int $patternPostId = 0;

    /**
     * Tracks document boundaries while WordPress renders a synced pattern or a queried post's content.
     * WordPress 6.8 renders the pattern with a new do_blocks() call, dropping ancestor context.
     *
     * @param array $args Block type registration arguments.
     * @param string $name Registered block type name.
     * @return array Registration arguments with the original pattern renderer wrapped.
     */
    public static function trackPatternSource(array $args, string $name): array
    {
        if (!in_array($name, ['core/block', 'core/post-content'], true) || !is_callable($args['render_callback'] ?? null)) {
            return $args;
        }
        $render = $args['render_callback'];
        /**
         * Renders this document and restores the enclosing pattern even if a nested render fails.
         *
         * @param array $attributes Current block attributes.
         * @param mixed ...$arguments Content and, when rendering a block instance, the WP_Block object.
         * @return string HTML returned by the registered renderer.
         */
        $args['render_callback'] = static function (array $attributes, ...$arguments) use ($render, $name) {
            $parent = self::$patternPostId;
            self::$patternPostId = $name === 'core/block' ? (int) ($attributes['ref'] ?? 0) : 0;
            try {
                return $render($attributes, ...$arguments);
            } finally {
                self::$patternPostId = $parent;
            }
        };
        return $args;
    }

    /**
     * Signs the active offer's owner and existing attribute fingerprint for use in public requests.
     *
     * @param string $attributeFingerprint Original fingerprint also used for calendar anchors.
     * @param int $pageId Page containing the rendered offer.
     * @return string Source-bound HMAC of the rendered offer.
     */
    public static function renderedFingerprint(string $attributeFingerprint, int $pageId): string
    {
        return self::sourceFingerprint($attributeFingerprint, self::$patternPostId ?: $pageId);
    }

    /**
     * Returns the valid additional questions stored on a block.
     *
     * @param array<string, mixed> $attributes Raw block attributes.
     * @return array<int, array{id: string, label: string, dataUse: string, type: string, required: bool, options: array<int, string>}>
     */
    public static function getQuestions(array $attributes): array
    {
        $rawQuestions = $attributes['questions'] ?? [];
        if (!is_array($rawQuestions)) {
            return [];
        }

        $questions = [];
        $knownIds = [];
        foreach ($rawQuestions as $rawQuestion) {
            if (!is_array($rawQuestion)) {
                continue;
            }

            $question = self::normalizeQuestion($rawQuestion, $knownIds);
            if ($question === null) {
                continue;
            }

            $knownIds[$question['id']] = true;
            $questions[] = $question;
        }

        return $questions;
    }

    /**
     * Build a stable selector for a published appointment block.
     *
     * The selector is not trusted as booking data. It only identifies the block
     * whose attributes are loaded again from the published post.
     *
     * @param array<string, mixed> $attributes Block attributes to fingerprint.
     * @param int|null $sourceId Owning post ID, omitted for legacy attribute-only references.
     * @return string HMAC for the selected offer.
     */
    public static function fingerprint(array $attributes, ?int $sourceId = null): string
    {
        $normalized = self::sortAssociativeArraysRecursively($attributes);

        $fingerprint = hash_hmac(
            'sha256',
            (string) wp_json_encode($normalized),
            wp_salt('nonce')
        );
        return $sourceId === null ? $fingerprint : self::sourceFingerprint($fingerprint, $sourceId);
    }

    /**
     * Binds the attributes to their owning page or pattern independently of their display order.
     *
     * @param string $fingerprint Attribute-only HMAC.
     * @param int $sourceId Post ID of the owning document.
     * @return string HMAC accepted only for an offer from this source.
     */
    private static function sourceFingerprint(string $fingerprint, int $sourceId): string
    {
        return hash_hmac('sha256', "rrze-appointment-offer\0" . $sourceId . "\0" . $fingerprint, wp_salt('nonce'));
    }

    /**
     * Checks WordPress frontend visibility before disclosing a saved calendar.
     *
     * @param \WP_Post $post Post containing the calendar.
     * @return bool Whether the current visitor may read its appointment times.
     */
    public static function canViewCalendar(\WP_Post $post): bool
    {
        if (post_password_required($post)) {
            return false;
        }
        if ($post->post_status === 'private') {
            return is_post_type_viewable($post->post_type)
                && is_user_logged_in() && current_user_can('read_post', $post->ID);
        }
        return $post->post_status === 'publish' && is_post_publicly_viewable($post);
    }

    /**
     * Resolve and validate the booking context from a published post.
     *
     * @param int    $postId       Published post containing the appointment block.
     * @param string $fingerprint  HMAC fingerprint of the raw block attributes.
     * @param string $slot         Canonical appointment slot identifier.
     * @param bool   $allowNotOpen Whether to allow a future booking window.
     * @return array<string, mixed>|\WP_Error Validated booking context or an error.
     */
    public static function resolvePublished(
        int $postId,
        string $fingerprint,
        string $slot,
        bool $allowNotOpen = false
    )
    {
        if ($postId <= 0 || !preg_match(self::FINGERPRINT_PATTERN, $fingerprint)) {
            return new \WP_Error(
                'rrze_appointment_invalid_block_reference',
                __('The appointment block could not be identified.', 'rrze-appointment')
            );
        }

        $post = get_post($postId);
        if (!$post instanceof \WP_Post || $post->post_status !== 'publish') {
            return new \WP_Error(
                'rrze_appointment_unpublished_post',
                __('This appointment is not available from a published post.', 'rrze-appointment')
            );
        }

        $matches = self::offers($post, $fingerprint);
        if (empty($matches)) {
            return new \WP_Error(
                'rrze_appointment_block_not_found',
                __('The appointment block is no longer available.', 'rrze-appointment')
            );
        }

        $date = substr($slot, 0, 10);
        foreach ($matches as [$sourceId, $attributes, $offerFingerprint]) {
            if (!preg_match(self::SLOT_PATTERN, $slot) || !isset(SlotGenerator::timestamps($attributes, $date, $date)[$slot])) {
                continue;
            }

            $context = self::validateContext($post, $attributes, $slot, $allowNotOpen);
            if (!is_wp_error($context)) {
                $origin = self::origin($sourceId, $attributes);
                if ($origin !== null) {
                    $context['booking_origin'] = $origin;
                } else {
                    $context['opening_selector'] = ['post' => $sourceId, 'fingerprint' => $offerFingerprint];
                }
            }
            return $context;
        }

        return new \WP_Error(
            'rrze_appointment_invalid_slot',
            __('This appointment is not part of the published appointment block.', 'rrze-appointment')
        );
    }

    /**
     * Finds matching saved schedules, including nested blocks, and applies registered defaults.
     * The caller supplies a post whose visibility has already been checked.
     *
     * @param \WP_Post $post Containing post.
     * @param string $fingerprint Identifier produced from the raw saved block.
     * @return array<int, array<string, mixed>> Matching prepared attributes.
     */
    public static function matchingAttributes(\WP_Post $post, string $fingerprint): array
    {
        return array_column(self::offers($post, $fingerprint), 1);
    }

    /**
     * Lists published offers with their owning document, optionally matching a frontend selector.
     *
     * @return list<array{int,array<string,mixed>,?string}> Source post, prepared attributes and source-bound fingerprint when matching a selector.
     */
    private static function offers(\WP_Post $post, ?string $fingerprint = null): array
    {
        $matches = [];
        $visited = [$post->ID => true];
        self::collectMatchingBlocks(parse_blocks($post->post_content), $fingerprint, $matches, $visited, $post->ID);
        // A cached attribute-only selector can match both a pattern and its detached copy.
        if ($fingerprint !== null && count(array_unique(array_column($matches, 2))) > 1) {
            return [];
        }
        return $matches;
    }

    /**
     * Identifies a block independently of mutable settings. Old unlimited blocks need no identifier.
     *
     * @return array{post:int,id:string}|null Canonical owning document and saved block UUID.
     */
    private static function origin(int $post, array $attributes): ?array
    {
        $id = $attributes['bookingLimitId'] ?? '';
        if (is_string($id) && preg_match('/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/Di', $id)) {
            return ['post' => $post, 'id' => strtolower($id)];
        }
        if (($attributes['bookingLimit'] ?? 0) > 0) {
            throw self::unidentifiedOffer();
        }
        return null;
    }

    /**
     * Loads the current rule from the owning published document, including synchronized patterns.
     *
     * @param array{post:int,id:string} $origin Trusted origin stored with a booking or subscription.
     * @return array<string,mixed>|null Published attributes, or null if the offer was removed.
     */
    public static function currentLimit(array $origin): ?array
    {
        $post = get_post($origin['post']);
        if (!$post instanceof \WP_Post || $post->post_status !== 'publish') {
            return null;
        }
        foreach (self::offers($post) as [$source, $attributes]) {
            if ($source === $post->ID && strtolower((string) ($attributes['bookingLimitId'] ?? '')) === $origin['id']) {
                return $attributes;
            }
        }
        return null;
    }

    /**
     * Resolves the selected offer for an opening subscription without a saved block UUID.
     *
     * @param array<string,mixed> $meta Stored subscription metadata.
     * @param string $slot Canonical local slot to claim.
     * @return array{post:int,id:string}|null Current origin, or null for an unlimited offer without an ID.
     * @throws AppointmentException When the stored selector no longer identifies a published offer.
     */
    public static function openingOrigin(#[\SensitiveParameter] array $meta, string $slot): ?array
    {
        if (!isset($meta['opening_selector'])) {
            return self::legacyOpeningOrigin($meta['post_link'] ?? '', $slot);
        }

        $selector = $meta['opening_selector'];
        $context = self::resolvePublished($selector['post'], $selector['fingerprint'], $slot);
        if (is_wp_error($context)) {
            throw self::unidentifiedOffer();
        }
        return $context['booking_origin'] ?? null;
    }

    /**
     * Attributes a historical opening link only when its saved page and slot identify one offer.
     * Ambiguous links involving a limited offer send the visitor back through the normal booking form.
     *
     * @param string $url Appointment page URL saved by earlier plugin versions.
     * @param string $slot Local slot saved with the subscription.
     * @return array{post:int,id:string}|null Identified offer or null when no limit applies.
     * @throws AppointmentException When a published page or applicable offer cannot be identified safely.
     */
    public static function legacyOpeningOrigin(string $url, string $slot): ?array
    {
        $postId = $url === '' ? 0 : url_to_postid($url);
        $post = $postId ? get_post($postId) : null;
        if (!$post instanceof \WP_Post || $post->post_status !== 'publish') {
            throw self::unidentifiedOffer();
        }
        $date = substr($slot, 0, 10);
        $origins = [];
        $limited = false;
        $pageHasLimit = false;
        foreach (self::offers($post) as [$source, $attributes]) {
            $pageHasLimit = $pageHasLimit || ($attributes['bookingLimit'] ?? 0) > 0;
            if (isset(SlotGenerator::timestamps($attributes, $date, $date)[$slot])) {
                $origins[] = self::origin($source, $attributes);
                $limited = $limited || ($attributes['bookingLimit'] ?? 0) > 0;
            }
        }
        if ((count($origins) > 1 && $limited) || (!$origins && $pageHasLimit)) {
            throw self::unidentifiedOffer();
        }
        return count($origins) === 1 ? $origins[0] : null;
    }

    /** Provides a safe recovery message for an unavailable or ambiguous offer. */
    public static function unidentifiedOffer(): AppointmentException
    {
        return new AppointmentException(
            __('Please return to the appointment page and select your offer again.', 'rrze-appointment'), 409
        );
    }

    /**
     * Normalizes one additional-question definition.
     *
     * @param array<string, mixed> $rawQuestion Raw question attributes.
     * @param array<string, bool>  $knownIds    Question IDs already accepted.
     * @return array{id: string, label: string, dataUse: string, type: string, required: bool, options: array<int, string>}|null
     */
    private static function normalizeQuestion(array $rawQuestion, array $knownIds): ?array
    {
        $id = sanitize_key((string) ($rawQuestion['id'] ?? ''));
        $label = sanitize_text_field((string) ($rawQuestion['label'] ?? ''));
        $dataUse = self::normalizeQuestionDataUse($rawQuestion['dataUse'] ?? '');
        $type = ($rawQuestion['type'] ?? '') === 'select' ? 'select' : 'text';

        if ($id === '' || $label === '' || $dataUse === '' || isset($knownIds[$id])) {
            return null;
        }

        $options = $type === 'select'
            ? self::normalizeQuestionOptions($rawQuestion['options'] ?? [])
            : [];
        if ($type === 'select' && $options === []) {
            return null;
        }

        return [
            'id' => $id,
            'label' => $label,
            'dataUse' => $dataUse,
            'type' => $type,
            'required' => !empty($rawQuestion['required']),
            'options' => $options,
        ];
    }

    /**
     * Sanitizes and limits a question's data-use explanation.
     *
     * @param mixed $dataUse Raw data-use value.
     */
    private static function normalizeQuestionDataUse($dataUse): string
    {
        $sanitized = sanitize_textarea_field((string) $dataUse);
        $limited = function_exists('mb_substr')
            ? mb_substr($sanitized, 0, self::QUESTION_DATA_USE_MAX_LENGTH)
            : substr($sanitized, 0, self::QUESTION_DATA_USE_MAX_LENGTH);

        return trim($limited);
    }

    /**
     * Returns unique, non-empty scalar options in their original order.
     *
     * @param mixed $rawOptions Raw option values.
     * @return array<int, string>
     */
    private static function normalizeQuestionOptions($rawOptions): array
    {
        if (!is_array($rawOptions)) {
            return [];
        }

        $options = [];
        $knownOptions = [];
        foreach ($rawOptions as $rawOption) {
            if (!is_scalar($rawOption)) {
                continue;
            }

            $option = sanitize_text_field((string) $rawOption);
            if ($option === '' || isset($knownOptions[$option])) {
                continue;
            }

            $knownOptions[$option] = true;
            $options[] = $option;
        }

        return $options;
    }

    /**
     * Collects appointment blocks matching a fingerprint, including reusable blocks.
     *
     * @param array<int, mixed>                $blocks                Parsed blocks to inspect.
     * @param string|null                      $fingerprint           Expected block fingerprint.
     * @param list<array{int,array<string,mixed>,?string}> $matches   Matched source, attributes and canonical selector, by reference.
     * @param array<int, bool>                 $visitedReusableBlocks Reusable block IDs, by reference.
     * @param int                              $sourceId              Document owning these blocks.
     */
    private static function collectMatchingBlocks(
        array $blocks,
        ?string $fingerprint,
        array &$matches,
        array &$visitedReusableBlocks,
        int $sourceId
    ): void {
        foreach ($blocks as $block) {
            if (!is_array($block)) {
                continue;
            }

            $blockName = (string) ($block['blockName'] ?? '');
            $attributes = is_array($block['attrs'] ?? null) ? $block['attrs'] : [];

            if ($blockName === self::BLOCK_NAME) {
                $sourceFingerprint = null;
                if ($fingerprint !== null) {
                    $legacyFingerprint = self::fingerprint($attributes);
                    $sourceFingerprint = self::sourceFingerprint($legacyFingerprint, $sourceId);
                }
                if ($fingerprint === null || hash_equals($sourceFingerprint, $fingerprint)
                    || hash_equals($legacyFingerprint, $fingerprint)) {
                    $matches[] = [$sourceId, self::prepareAttributes($attributes), $sourceFingerprint];
                }
            }

            if ($blockName === 'core/block') {
                $reusableBlockId = (int) ($attributes['ref'] ?? 0);
                if ($reusableBlockId > 0 && empty($visitedReusableBlocks[$reusableBlockId])) {
                    $visitedReusableBlocks[$reusableBlockId] = true;
                    $reusableBlock = get_post($reusableBlockId);
                    if (
                        $reusableBlock instanceof \WP_Post
                        && $reusableBlock->post_type === 'wp_block'
                        && $reusableBlock->post_status === 'publish'
                        && empty($reusableBlock->post_password)
                    ) {
                        self::collectMatchingBlocks(
                            parse_blocks($reusableBlock->post_content),
                            $fingerprint,
                            $matches,
                            $visitedReusableBlocks,
                            $reusableBlockId
                        );
                    }
                }
            }

            if (!empty($block['innerBlocks']) && is_array($block['innerBlocks'])) {
                self::collectMatchingBlocks(
                    $block['innerBlocks'],
                    $fingerprint,
                    $matches,
                    $visitedReusableBlocks,
                    $sourceId
                );
            }
        }
    }

    /**
     * Applies registered block defaults before validating attributes.
     *
     * @param array<string, mixed> $attributes Raw block attributes.
     * @return array<string, mixed>
     */
    private static function prepareAttributes(array $attributes): array
    {
        $blockType = \WP_Block_Type_Registry::get_instance()->get_registered(self::BLOCK_NAME);
        if (!$blockType instanceof \WP_Block_Type) {
            return $attributes;
        }

        return $blockType->prepare_attributes_for_render($attributes);
    }

    /**
     * Builds a validated booking context from published block attributes.
     *
     * @param \WP_Post            $post         Published post containing the block.
     * @param array<string, mixed> $attributes   Prepared block attributes.
     * @param string               $slot         Canonical appointment slot identifier.
     * @param bool                 $allowNotOpen Whether to allow a future booking window.
     * @return array<string, mixed>|\WP_Error Validated context or an error.
     */
    private static function validateContext(
        \WP_Post $post,
        array $attributes,
        string $slot,
        bool $allowNotOpen = false
    )
    {
        $bookingCutoff = max(0, (int) ($attributes['bookingCutoff'] ?? 0));
        $bookingMaxAdvance = max(0, (int) ($attributes['bookingMaxAdvance'] ?? 0));
        $slotStart = self::getSlotStart($slot);
        $now = current_datetime();
        if (
            !$slotStart
            || BookingWindow::isClosed($slotStart, $now, $bookingCutoff)
        ) {
            return new \WP_Error(
                'rrze_appointment_booking_cutoff',
                __('This appointment can no longer be booked.', 'rrze-appointment')
            );
        }
        $bookingNotOpen = BookingWindow::isNotOpen($slotStart, $now, $bookingMaxAdvance);
        if ($bookingNotOpen && !$allowNotOpen) {
            return new \WP_Error(
                'rrze_appointment_booking_not_open',
                __('This appointment cannot be booked yet.', 'rrze-appointment')
            );
        }

        $host = self::resolveHost($attributes);
        if (is_wp_error($host)) {
            return $host;
        }

        $templateId = self::resolveTemplateId($attributes);
        if (is_wp_error($templateId)) {
            return $templateId;
        }

        $postLink = get_permalink($post);

        return [
            'title' => sanitize_text_field(
                (string) ($attributes['title'] ?? __('Appointment', 'rrze-appointment'))
            ),
            'location' => sanitize_text_field((string) ($attributes['location'] ?? '')),
            'person_id' => $host['id'],
            'person_name' => $host['name'],
            'person_email' => $host['email'],
            'tpl_id' => $templateId,
            'questions' => self::getQuestions($attributes),
            'disable_sso' => !empty($attributes['disableSso']),
            'post_link' => $postLink ? esc_url_raw($postLink) : home_url('/'),
            'booking_not_open' => $bookingNotOpen,
            'booking_opens_at' => $slotStart->getTimestamp() - ($bookingMaxAdvance * MINUTE_IN_SECONDS),
            'booking_closes_at' => $slotStart->getTimestamp() - ($bookingCutoff * MINUTE_IN_SECONDS),
        ];
    }

    /**
     * Resolves and validates the configured appointment host.
     *
     * FAUdir is an optional import source. Copied contact details remain valid
     * if the source post is removed after the appointment was published.
     *
     * @param array<string, mixed> $attributes Prepared block attributes.
     * @return array{id: int, name: string, email: string}|\WP_Error
     */
    private static function resolveHost(array $attributes)
    {
        $personId = (int) ($attributes['personId'] ?? 0);
        if ($personId < 0) {
            return new \WP_Error(
                'rrze_appointment_invalid_host',
                __('The configured host is invalid.', 'rrze-appointment')
            );
        }

        $personName = sanitize_text_field((string) ($attributes['personName'] ?? ''));
        $personEmailValue = trim((string) ($attributes['personEmail'] ?? ''));
        if ($personEmailValue !== '' && !is_email($personEmailValue)) {
            return new \WP_Error(
                'rrze_appointment_invalid_host_email',
                __('The configured host email address is invalid.', 'rrze-appointment')
            );
        }
        $personEmail = sanitize_email($personEmailValue);

        if ($personId > 0) {
            $person = get_post($personId);
            if (self::isPublishedPerson($person)) {
                if ($personName === '') {
                    $personName = self::getPersonName($person);
                }
            } else {
                $personId = 0;
            }
        }

        if ($personName === '') {
            return new \WP_Error(
                'rrze_appointment_missing_host',
                __('A host name is required for this appointment.', 'rrze-appointment')
            );
        }
        if ($personEmail === '') {
            return new \WP_Error(
                'rrze_appointment_missing_host_email',
                __('A host email address is required for this appointment.', 'rrze-appointment')
            );
        }

        return [
            'id' => $personId,
            'name' => $personName,
            'email' => $personEmail,
        ];
    }

    /**
     * Determines whether a post is a published FAUdir person.
     *
     * @param mixed $person Candidate post.
     */
    private static function isPublishedPerson($person): bool
    {
        return $person instanceof \WP_Post
            && $person->post_type === 'custom_person'
            && $person->post_status === 'publish';
    }

    /**
     * Resolves and validates the configured mail-template ID.
     *
     * @param array<string, mixed> $attributes Prepared block attributes.
     * @return int|\WP_Error
     */
    private static function resolveTemplateId(array $attributes)
    {
        $templateId = (int) ($attributes['tplId'] ?? 0);
        if ($templateId < 0) {
            return new \WP_Error(
                'rrze_appointment_invalid_template',
                __('The configured mail template is invalid.', 'rrze-appointment')
            );
        }
        if ($templateId === 0) {
            return 0;
        }

        $template = get_post($templateId);
        if (
            !$template instanceof \WP_Post
            || $template->post_type !== MailTemplatePost::POST_TYPE
            || $template->post_status !== 'publish'
        ) {
            return new \WP_Error(
                'rrze_appointment_invalid_template',
                __('The configured mail template is not published.', 'rrze-appointment')
            );
        }

        return $templateId;
    }

    /**
     * Parses the starting date and time from a canonical slot identifier.
     */
    private static function getSlotStart(string $slot): ?\DateTimeImmutable
    {
        if (!preg_match(self::SLOT_PATTERN, $slot, $matches)) {
            return null;
        }

        $dateTime = \DateTimeImmutable::createFromFormat(
            '!Y-m-d H:i',
            $matches[1] . ' ' . $matches[2],
            wp_timezone()
        );
        $errors = \DateTimeImmutable::getLastErrors();
        if (
            !$dateTime
            || (is_array($errors) && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))
            || $dateTime->format('Y-m-d H:i') !== $matches[1] . ' ' . $matches[2]
        ) {
            return null;
        }

        return $dateTime;
    }

    /**
     * Builds a display name from a published FAUdir person.
     */
    private static function getPersonName(\WP_Post $person): string
    {
        $parts = array_filter([
            (string) get_post_meta($person->ID, 'person_honorificPrefix', true),
            (string) get_post_meta($person->ID, 'person_givenName', true),
            (string) get_post_meta($person->ID, 'person_familyName', true),
        ]);

        return sanitize_text_field(trim(implode(' ', $parts)) ?: $person->post_title);
    }

    /**
     * Sorts associative arrays recursively while preserving list order.
     *
     * @param array<mixed> $value Value to normalize for fingerprinting.
     * @return array<mixed>
     */
    private static function sortAssociativeArraysRecursively(array $value): array
    {
        foreach ($value as $key => $entry) {
            if (is_array($entry)) {
                $value[$key] = self::sortAssociativeArraysRecursively($entry);
            }
        }

        if (!self::isList($value)) {
            ksort($value);
        }

        return $value;
    }

    /**
     * PHP 7.4-compatible equivalent of array_is_list().
     *
     * @param array<mixed> $value Array to inspect.
     */
    private static function isList(array $value): bool
    {
        $expectedKey = 0;
        foreach ($value as $key => $_entry) {
            if ($key !== $expectedKey) {
                return false;
            }
            ++$expectedKey;
        }

        return true;
    }
}
