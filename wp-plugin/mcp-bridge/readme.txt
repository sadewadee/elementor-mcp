=== MCP Bridge for Elementor ===
Contributors: mcp-elementor
Tags: elementor, rest-api, mcp, automation
Requires at least: 5.6
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 0.1.0
License: GPLv3
License URI: https://www.gnu.org/licenses/gpl-3.0.html

REST API endpoints for MCP server to manage Elementor data.

== Description ==

MCP Bridge exposes REST API endpoints that allow an MCP (Model Context Protocol) server to read and write Elementor page data, query site capabilities, and manage backups.

**Requires:**
* WordPress 5.6+
* Elementor 3.x+
* PHP 7.4+

**Endpoints:**
* GET /wp-json/mcp-bridge/v1/capabilities - site info and available widgets
* GET /wp-json/mcp-bridge/v1/elementor/page/{id} - read Elementor data
* POST /wp-json/mcp-bridge/v1/elementor/page/{id} - write Elementor data
* GET /wp-json/mcp-bridge/v1/backup/list/{page_id} - list backups
* POST /wp-json/mcp-bridge/v1/backup/restore/{backup_id} - restore backup

All endpoints require authentication via WordPress Application Passwords and the `edit_pages` capability.

== Installation ==

1. Upload the `mcp-bridge` folder to `/wp-content/plugins/`
2. Activate the plugin through the Plugins menu
3. Create an Application Password for your MCP agent user (Users > Your Profile > Application Passwords)

== Changelog ==

= 0.1.0 =
* Initial release with capabilities, page CRUD, and backup endpoints
