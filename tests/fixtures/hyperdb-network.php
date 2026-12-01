<?php

use RRZE\Appointment\Booking\TokenManager;
use RRZE\Appointment\Storage\StorageMaintenance;

if (PHP_SAPI !== 'cli' || !defined('RRZE_APPOINTMENT_STORAGE_TEST_BOOTSTRAP_ONLY')) {
    exit;
}

/** Enables the multisite maintenance entry point for this fixture. */
function is_multisite(): bool { return true; }

/** Selects the isolated network in the synthetic blogs tables. */
function get_current_network_id(): int { return 1; }

/** Maps the currently selected options table to its synthetic site ID. */
function get_current_blog_id(): int
{
    return preg_match('/^wp_(\d+)_options$/', $GLOBALS['wpdb']->options, $site) ? (int) $site[1] : 1;
}

/** Selects the second site's options table for its real storage preflight. */
function switch_to_blog(int $id): void { $GLOBALS['wpdb']->options = 'wp_' . $id . '_options'; }

/** Returns to the network's main site after a switched check. */
function restore_current_blog(): void { $GLOBALS['wpdb']->options = 'wp_options'; }

/** Computes the plugin and file name used by the network activation check. */
function plugin_basename(string $path): string { return basename(dirname($path)) . '/' . basename($path); }

/** The fixture network uses site-local plugin activation. */
function get_network_option(int $network, string $name, mixed $default): mixed { return $default; }

/** Marks only the main site active while the second site retains a legacy booking option. */
function get_blog_option(int $site, string $name, mixed $default): mixed
{
    return $name === 'active_plugins' && $site === 1
        ? [plugin_basename(dirname(__DIR__, 2) . '/rrze-appointment.php')]
        : $default;
}

define('RRZE_APPOINTMENT_ENCRYPTION_KEY', base64_encode(str_repeat('n', 32)));
foreach ([$wpdb->primary, $wpdb->replica] as $database) {
    $database->db->exec('CREATE TABLE wp_blogs (blog_id INTEGER PRIMARY KEY, site_id INTEGER)');
    $database->db->exec('INSERT INTO wp_blogs VALUES (1, 1)');
}
$wpdb->primary->db->exec('INSERT INTO wp_blogs VALUES (2, 1)');
$wpdb->secondPrimary->seed(TokenManager::PENDING_OPTION, serialize([]));
if ($scenario === 'network-pool-churn') {
    $wpdb->persistent = false;
    $wpdb->max_connections = 2;
    // Twelve sites exceed both the two-connection pool and the first ten-ID inventory batch.
    for ($id = 3; $id <= 12; ++$id) {
        $wpdb->primary->db->exec("INSERT INTO wp_blogs VALUES ($id, 1)");
        $site = new BookingTestDatabase();
        $site->options = 'wp_' . $id . '_options';
        $site->db->exec("CREATE TABLE {$site->options} (option_name TEXT PRIMARY KEY, option_value TEXT, autoload TEXT)");
        $wpdb->extraSites[$id] = $site;
    }
}
$wpdb->inventory->denyLock = $scenario === 'network-lock-busy';

$reports = [];
/** Captures public results and simulates schema changes or lock loss between two site checks. */
$report = static function (array $row) use ($wpdb, $scenario, &$reports): void {
    $reports[] = $row;
    if (($row['site_id'] ?? 0) === 1) {
        if ($scenario === 'network-schema-changed') {
            $wpdb->primary->schema = 'different_network';
        } elseif ($scenario === 'network-lock-lost') {
            $wpdb->inventory->lostLock = true;
        } elseif ($scenario === 'network-inventory-schema-changed') {
            $wpdb->inventory->schema = 'different_network';
        }
    }
};
$failure = failure(static fn() => StorageMaintenance::run('preflight', true, $report));
return [
    'failure' => $failure,
    'reports' => $reports,
    'peakLocks' => [$wpdb->inventory->peakLocks, $wpdb->primary->peakLocks, $wpdb->secondPrimary->peakLocks, $wpdb->replica->peakLocks],
    'released' => !$wpdb->inventory->activeLocks && !$wpdb->primary->activeLocks && !$wpdb->secondPrimary->activeLocks && !$wpdb->replica->activeLocks,
    'closed' => $wpdb->inventory->dbh->closed,
    'evictedNetworkWriter' => in_array($wpdb->primary->dbh, $wpdb->evicted, true),
];
