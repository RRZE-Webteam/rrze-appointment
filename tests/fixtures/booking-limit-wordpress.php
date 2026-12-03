<?php

/** Isolated WordPress, clock, identity and delivery boundaries for the quota scenarios. */
namespace RRZE\Appointment {
    final class Rights {
        /** Supplies the passive SSO session independently of the submitted email. */
        public static function get(): array {
            return ['authenticated' => true, 'bookerEmail' => $GLOBALS['ssoEmail'] ?? 'lea@example.test', 'bookerName' => 'Lea'];
        }
    }
}
namespace RRZE\Appointment\Notification {
    /** Uses the same scenario clock for opening links as for reservations. */
    function time(): int { return $GLOBALS['testNow']; }
}
namespace RRZE\Appointment\Mail {
    final class Mailer {
        /** Substitutes variables into the synthetic message. */
        public static function render(string $body, array $variables): string { return strtr($body, $variables); }
        /** Records delivery without contacting a mail transport. */
        public static function send(string $recipient, ...$args): bool {
            $GLOBALS['deliveries'][] = $recipient;
            return true;
        }
    }
    final class MailTemplatePost {
        /** Resolves the selected template for the request email. */
        public static function getForDelivery(int $templateId, string $type): array {
            return self::getDefault($type);
        }
        /** Supplies a minimal valid template for each delivery path. */
        public static function getDefault(string $type): array {
            return ['subject' => '[title]', 'body' => '[confirmation_link]', 'body_html' => '<p>[title]</p>'];
        }
    }
}
namespace RRZE\Appointment\Presentation {
    final class PublicPageRenderer {
        /** The synthetic confirmation page requires no display fields. */
        public function getAppointmentDetails(...$args): array { return []; }
        /** A successful confirmation returns to the fixture without emitting HTML. */
        public function renderConfirmation(...$args): void {}
        /** Exposes rendering failures to Jest rather than treating them as successful confirmations. */
        public function renderError(string $message, ...$args): never { throw new \RuntimeException($message); }
    }
}
namespace {
    if (PHP_SAPI !== 'cli') {
        exit;
    }
    define('ABSPATH', __DIR__);
    define('MINUTE_IN_SECONDS', 60);
    define('HOUR_IN_SECONDS', 3600);
    define('DAY_IN_SECONDS', 86400);
    require __DIR__ . '/legacy-booking-storage.php';
    require __DIR__ . '/guest-rate-limit-storage.php';
    require dirname(__DIR__, 2) . '/rrze-appointment.php';

    class WP_Post {
        public int $ID = 42;
        public string $post_type = 'page';
        public string $post_status = 'publish';
        public string $post_content = '';
    }
    class WP_Block_Type_Registry {
        /** Returns the synthetic registry for explicitly configured published blocks. */
        public static function get_instance(): self { return new self(); }
        /** Defaults are checked separately against Gutenberg's block schema. */
        public function get_registered(string $name): mixed { return null; }
    }
    class WP_Error {
        /** Captures a normal WordPress domain error for the public controller. */
        public function __construct(private string $code, private string $message) {}
        /** Returns the original user-facing message. */
        public function get_error_message(): string { return $this->message; }
    }
    final class AjaxResult extends RuntimeException {
        /** Simulates WordPress terminating a JSON response. */
        public function __construct(public bool $success, public mixed $data) { parent::__construct(); }
    }

    /** Suppresses plugin hook registration in the CLI fixture. */
    function add_action(...$args): void {}
    /** Suppresses the plugin deactivation hook. */
    function register_deactivation_hook(...$args): void {}
    /** Returns the one published page containing both synthetic blocks. */
    function get_post($id): ?WP_Post { return match ($id) { 42 => $GLOBALS['page'], 43 => $GLOBALS['secondPage'], 83 => $GLOBALS['pattern'], default => null }; }
    /** Restores the published tree prepared by the scenario. */
    function parse_blocks(string $content): array { return json_decode($content, true, 512, JSON_THROW_ON_ERROR); }
    /** Encodes attributes for the real server-side fingerprint. */
    function wp_json_encode($value): string { return json_encode($value, JSON_THROW_ON_ERROR); }
    /** Resolves the stored public link of a historical subscription. */
    function url_to_postid(string $url): int { return $url === get_permalink($GLOBALS['page']) ? 42 : 0; }
    /** Represents WordPress's published post URL. */
    function get_permalink($post): string { return 'https://example.test/consultation'; }
    /** No custom imprint page is present. */
    function get_page_by_path($slug): mixed { return null; }
    /** Builds a local synthetic URL. */
    function home_url(string $path = ''): string { return 'https://example.test' . $path; }
    /** Builds the public action links used in mail. */
    function add_query_arg($key, $value, $url): string { return $url . '?' . http_build_query([$key => $value]); }
    /** All fixture URLs are already valid. */
    function esc_url_raw($url): string { return $url; }
    /** Identifies a WordPress error from block or opening-link resolution. */
    function is_wp_error($value): bool { return $value instanceof WP_Error; }
    /** Uses the source language so a domain rejection can be distinguished from another error. */
    function __(string $value, string $domain): string { return $value; }
    /** Accepts the synthetic nonce at the public AJAX boundary. */
    function check_ajax_referer(...$args): int { return 1; }
    /** Accepts only the confirmation nonce passed by the fixture. */
    function wp_verify_nonce($nonce, $action): bool { return $nonce === 'test-nonce'; }
    /** All submitted fixture data is already unslashed. */
    function wp_unslash($value): mixed { return $value; }
    /** Normalizes synthetic text input. */
    function sanitize_text_field(string $value): string { return trim(strip_tags($value)); }
    /** Normalizes a cancellation reason before composing mail. */
    function sanitize_textarea_field(string $value): string { return trim(strip_tags($value)); }
    /** Validates the ASCII fixture addresses. */
    function is_email($value): string|false { return filter_var($value, FILTER_VALIDATE_EMAIL); }
    /** Supplies sanitized addresses for the SSO path. */
    function sanitize_email(string $value): string { return is_email($value) ?: ''; }
    /** Normalizes positive post identifiers. */
    function absint($value): int { return abs((int) $value); }
    /** Uses Berlin time independently of PHP's UTC default. */
    function wp_timezone(): DateTimeZone { return new DateTimeZone('Europe/Berlin'); }
    /** Returns the current simulated local time. */
    function current_datetime(): DateTimeImmutable {
        return (new DateTimeImmutable('@' . $GLOBALS['testNow']))->setTimezone(wp_timezone());
    }
    /** Supplies epoch time for the slot generator. */
    function current_time($format, $gmt = false): int { return $GLOBALS['testNow']; }
    /** Formats synthetic dates in delivery templates. */
    function date_i18n($format, $timestamp): string { return gmdate($format, $timestamp); }
    /** Reads site-local fixture options. */
    function get_option($name, $default = false): mixed { return $GLOBALS['options'][$name] ?? $default; }
    /** Writes the legacy storage test double's logical state. */
    function update_option($name, $value, $autoload = null): bool {
        $GLOBALS['options'][$name] = $value;
        return true;
    }
    /** Models acquisition of an unowned opening-link lock. */
    function add_option($name, $value, ...$args): bool {
        return !isset($GLOBALS['options'][$name]) && update_option($name, $value);
    }
    /** Removes the fixture option when a lock is released. */
    function delete_option($name): bool { unset($GLOBALS['options'][$name]); return true; }
    /** Generates distinct UUIDs for links and reservations. */
    function wp_generate_uuid4(): string {
        static $id = 0;
        return sprintf('00000000-0000-4000-8000-%012d', ++$id);
    }
    /** Derives synthetic cancellation tokens. */
    function wp_hash($value, $scheme): string { return hash_hmac('sha256', $value, wp_salt($scheme)); }
    /** Accepts scheduling without starting a background worker in this fixture. */
    function wp_schedule_single_event(...$args): bool { return true; }
    /** Reports an empty cron queue for opening subscriptions. */
    function wp_next_scheduled(...$args): false { return false; }
    /** No scheduler side effects are required for this fixture. */
    function wp_clear_scheduled_hook(...$args): int { return 0; }
    /** Returns a successful AJAX result to the calling scenario. */
    function wp_send_json_success($data): never { throw new AjaxResult(true, $data); }
    /** Returns a rejected AJAX result to the calling scenario. */
    function wp_send_json_error($data, $status = 200): never { throw new AjaxResult(false, $data); }
}
