=== RRZE Appointment ===
Contributors: rrze-webteam
Tags: appointments, calendar, booking
Requires at least: 6.8
Tested up to: 7.1.4
Requires PHP: 8.2
Stable tag: 2.5.4
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/gpl-2.0.html
Plugin URI: https://github.com/RRZE-Webteam/rrze-appointment
Author: RRZE Webteam
Author URI: https://www.rrze.fau.de
Text Domain: rrze-appointment

== Description ==

RRZE Appointment lets you manage appointments and office hours directly in WordPress. Visitors request an appointment and receive an email with a link to the confirmation page. The plugin also supports email reminders, early-slot notifications, SSO login, and automatic data import from FAUdir. Customizable templates and Gutenberg block integration make setup quick and flexible.

== Installation ==

1. Install the plugin via WordPress or upload it to /wp-content/plugins/
2. Activate the plugin
3. Use the "RRZE Appointment" block in the block editor

== Features ==

* Quick and easy creation of consultation/office hours
* Visitors complete their booking by selecting “Confirm appointment” on the confirmation page
* Optional personal booking limit per offer and calendar day, week, or month
* Reminder email sent 1 day before the appointment
* Configurable automatic deletion of completed booking data
* Notifications when an earlier slot becomes available
* Integration of person data from FAUdir
* Booking management with view-only roles for all retained bookings or upcoming and ongoing appointments
* Browser printing by date range and host, grouped by day and office hour
* Flexible customization options
* Consistent with the FAU corporate design
* Templates for customizing email notifications
* Includes ready-to-use templates
* Adapted to the layouts of the "FAU Einrichtungen" and "FAU Elemental" themes
* Supports FAU faculty color schemes
* Can be inserted as a Gutenberg block in posts and pages for flexible placement
* Site Editor templates and template parts are not supported

== Dependencies ==

Required for full functionality; plugin also works standalone with reduced features.

* RRZE Access Control: https://gitlab.rrze.fau.de/rrze-webteam/rrze-ac
* RRZE SSO: https://github.com/RRZE-Webteam/rrze-sso
* RRZE FAUdir: https://github.com/RRZE-Webteam/rrze-faudir

With these plugins, integration with SSO and FAUdir is enabled. 
Users booking appointments log in via SSO using their IdM credentials. 
Person data can be imported automatically from FAUdir. 
For example, office hours or consultation appointments are generated if defined in FAUdir.

== Public booking endpoint ==

When RRZE Settings controls REST access, visit an Appointment site once, then approve "RRZE Appointment: booking login" under Network Admin > RRZE Settings > REST API > Registered public endpoints. This declares only POST /rrze/v2/appointment/booker; registration alone does not grant access. A namespace allowlist does not replace the checkbox approval in current RRZE Settings versions. On older versions without this registry, allow only /rrze/v2/appointment/booker.

Identity requests require the same origin as the configured site home URL and responses must not be cached. Booking submission still validates the SSO session. Test login, return to the selected slot, and booking submission after deployment.

== License ==

GPL-2.0-or-later
https://www.gnu.org/licenses/gpl-2.0.html

== Credits ==

Developed and maintained by the RRZE Webteam, Friedrich-Alexander-Universität Erlangen-Nürnberg (FAU)  
https://github.com/RRZE-Webteam/rrze-appointment
