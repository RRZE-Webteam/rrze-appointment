<?php

namespace RRZE\Appointment\Admin;

use RRZE\Appointment\Configuration\PluginSettings;

defined('ABSPATH') || exit;

/**
 * Authorizes access to the appointment management screen and its actions.
 */
final class AppointmentPermissions
{
    /**
     * Checks the base grant; SSO is deliberately separate so users can reach login.
     */
    public static function currentUserCanManage(): bool
    {
        return self::bookingLevel(AccessPolicy::read()) >= AccessPolicy::VIEW_UPCOMING;
    }

    /** Checks whether the current booking grant includes retained past appointments, before SSO and retention checks. */
    public static function canViewPast(): bool
    {
        return self::bookingLevel(AccessPolicy::read()) >= AccessPolicy::VIEW_ALL;
    }

    /** Checks whether the current booking grant allows cancellations, before the separate SSO check. */
    public static function canCancel(): bool
    {
        return self::bookingLevel(AccessPolicy::read()) === AccessPolicy::VIEW_AND_CANCEL;
    }

    /**
     * Checks the configured role or, on an unrestricted site, its original booking permissions.
     *
     * @param array|\WP_Error|null $policy Policy already read for this decision.
     */
    private static function bookingLevel(array|\WP_Error|null $policy): int
    {
        if ($policy !== null) {
            return is_array($policy) ? AccessPolicy::bookingLevel($policy, get_current_user_id()) : AccessPolicy::NO_BOOKINGS;
        }
        if (current_user_can('manage_options')) {
            return AccessPolicy::VIEW_AND_CANCEL;
        }

        $userId = get_current_user_id();
        if (
            $userId < 1
            || !is_user_member_of_blog($userId, get_current_blog_id())
        ) {
            return AccessPolicy::NO_BOOKINGS;
        }

        $allowedUserIds = PluginSettings::get('appointment_manager_user_ids');
        return is_array($allowedUserIds) && in_array($userId, array_map('absint', $allowedUserIds), true)
            ? AccessPolicy::VIEW_AND_CANCEL : AccessPolicy::NO_BOOKINGS;
    }

    /** Authorizes reading upcoming bookings with the current site grant and any required SSO session. */
    public static function dataAccess(): true|\WP_Error
    {
        $policy = AccessPolicy::read();
        if (is_wp_error($policy)) {
            return $policy;
        }
        return self::bookingLevel($policy) >= AccessPolicy::VIEW_UPCOMING ? BackendSsoAccess::check() : self::forbidden();
    }

    /** Authorizes either kind of responsible administrator to open the protected role editor. */
    public static function grantsAccess(): true|\WP_Error
    {
        return AccessPolicy::owner() ? BackendSsoAccess::check() : new \WP_Error('rrze_appointment_grants_forbidden',
            __('Only responsible people can manage permissions. Contact a responsible person or support if responsibility needs to be reassigned.', 'rrze-appointment'), ['status' => 403]);
    }

    /** Returns a useful denial without revealing granted accounts in REST responses. */
    public static function forbidden(): \WP_Error
    {
        return new \WP_Error('rrze_appointment_forbidden',
            __('Your account is not authorized for this appointment management. Contact a responsible person if you need to view or cancel appointments.', 'rrze-appointment'),
            ['status' => 403]);
    }
}
