<?php

namespace RRZE\Appointment\Booking;

use RRZE\Appointment\AppointmentException;
use RRZE\Appointment\Storage\BookingStorage;

defined('ABSPATH') || exit;

/** Enforces personal offer limits against the site-locked booking snapshot. */
final class BookingLimit
{
    /**
     * Counts confirmed appointments, active reservations and retained daily totals.
     * A slot's local start determines its calendar period, including across DST and New Year.
     *
     * @param string $slot Canonical local slot identifier.
     * @param int $now Timestamp used to check reservation and history expiry.
     * @param array $meta Trusted reservation metadata with a validated email and offer origin.
     * @param array $policy Current published block attributes.
     * @param array $confirmed Confirmed metadata keyed by slot.
     * @param array $pending Unexpired, valid pending entries.
     * @throws AppointmentException When this visitor has used the available places.
     */
    public static function check(
        string $slot,
        #[\SensitiveParameter] array $meta,
        array $policy,
        #[\SensitiveParameter] array $confirmed,
        #[\SensitiveParameter] array $pending,
        int $now
    ): void {
        [$start, $end] = self::period($slot, $policy['bookingLimitPeriod'] ?? 'week');
        $from = $start->format('Y-m-d');
        $until = $end->format('Y-m-d');
        $origin = $meta['booking_origin'];
        $email = strtolower(trim($meta['booker_email']));
        foreach ($pending as $entry) {
            $confirmed[$entry['slot']] ??= $entry['meta'];
        }
        $count = 0;
        foreach ($confirmed as $otherSlot => $other) {
            $date = substr((string) $otherSlot, 0, 10);
            if ($date >= $from && $date < $until && ($other['booking_origin'] ?? null) === $origin
                && strtolower(trim($other['booker_email'] ?? '')) === $email) {
                ++$count;
            }
        }
        $history = self::unexpired(BookingStorage::quotaHistory(), $now);
        for ($day = $start; $history && $day < $end; $day = $day->modify('+1 day')) {
            $key = self::dailyKey($origin, $email, $day->format('Y-m-d'));
            foreach ($history as $counts) {
                $count += $counts[$key] ?? 0;
            }
        }
        if ($count >= $policy['bookingLimit']) {
            throw new AppointmentException(
                __('You have reached the booking limit for this offer and period.', 'rrze-appointment'), 409
            );
        }
    }

    /**
     * Transfers attended bookings into expiring daily counts before retention deletes their details.
     * Each group expires at the exclusive end of the rule in effect at cleanup.
     *
     * @param array $removed Expired confirmed metadata keyed by slot.
     * @return array|null Changed history or null when the stored totals already match.
     */
    public static function afterRetention(#[\SensitiveParameter] array $removed): ?array
    {
        $previous = BookingStorage::quotaHistory();
        $now = current_datetime()->getTimestamp();
        $history = self::unexpired($previous, $now);
        $policies = [];
        foreach ($removed as $slot => $meta) {
            $origin = $meta['booking_origin'] ?? null;
            if (!$origin || empty($meta['booker_email'])) {
                continue;
            }
            $policy = $policies[$origin['post']][$origin['id']] ??= AppointmentBlock::currentLimit($origin) ?? [];
            if (($policy['bookingLimit'] ?? 0) <= 0) {
                continue;
            }
            [, $end] = self::period($slot, $policy['bookingLimitPeriod'] ?? 'week');
            $expiry = $end->getTimestamp();
            if ($expiry > $now) {
                $key = self::dailyKey($origin, strtolower(trim($meta['booker_email'])), substr($slot, 0, 10));
                $history[$expiry][$key] = ($history[$expiry][$key] ?? 0) + 1;
            }
        }
        return $history === $previous ? null : $history;
    }

    /** Drops entire expiry groups even if the scheduled cleanup has not yet run. */
    private static function unexpired(array $history, int $now): array
    {
        return array_filter($history, static fn(int $expires): bool => $expires > $now, ARRAY_FILTER_USE_KEY);
    }

    /** Creates an unlinkable daily counter key, scoped to this site, offer and normalized email. */
    private static function dailyKey(array $origin, #[\SensitiveParameter] string $email, string $date): string
    {
        $scope = ['rrze-appointment-quota', get_current_blog_id(), $origin['post'], $origin['id'], $email, $date];
        return hash_hmac('sha256', implode("\0", $scope), wp_salt('auth'));
    }

    /** @return array{\DateTimeImmutable,\DateTimeImmutable} Half-open local calendar interval. */
    private static function period(string $slot, string $period): array
    {
        $day = new \DateTimeImmutable(substr($slot, 0, 10), wp_timezone());
        $start = match ($period) {
            'day' => $day,
            'month' => $day->modify('first day of this month'),
            default => $day->modify('monday this week'),
        };
        $end = $start->modify(match ($period) {
            'day' => '+1 day', 'month' => '+1 month', default => '+1 week',
        });
        return [$start, $end];
    }
}
