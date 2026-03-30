<?php
/**
 * Plugin Name: MCP Bridge for Elementor
 * Description: REST API endpoints for MCP server to manage Elementor data
 * Version: 0.1.0
 * Requires PHP: 7.4
 * Requires at least: 5.6
 * License: GPLv3
 * Author: MCP Elementor
 */

defined('ABSPATH') || exit;

define('MCP_BRIDGE_VERSION', '0.1.0');
define('MCP_BRIDGE_PATH', plugin_dir_path(__FILE__));

// Load includes
require_once MCP_BRIDGE_PATH . 'includes/class-elementor-api.php';
require_once MCP_BRIDGE_PATH . 'includes/class-capabilities.php';
require_once MCP_BRIDGE_PATH . 'includes/class-backup.php';

/**
 * Register REST API routes.
 */
add_action('rest_api_init', function () {
    $namespace = 'mcp-bridge/v1';

    // Check Elementor is active
    if (!did_action('elementor/loaded')) {
        register_rest_route($namespace, '/capabilities', [
            'methods'             => 'GET',
            'callback'            => function () {
                return new WP_Error(
                    'elementor_not_active',
                    'Elementor plugin is not active on this site.',
                    ['status' => 503]
                );
            },
            'permission_callback' => 'mcp_bridge_permission_check',
        ]);
        return;
    }

    $elementor_api  = new MCP_Bridge_Elementor_API();
    $capabilities   = new MCP_Bridge_Capabilities();
    $backup         = new MCP_Bridge_Backup();

    // GET /capabilities
    register_rest_route($namespace, '/capabilities', [
        'methods'             => 'GET',
        'callback'            => [$capabilities, 'get_capabilities'],
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // GET /elementor/page/(?P<id>\d+)
    register_rest_route($namespace, '/elementor/page/(?P<id>\\d+)', [
        'methods'             => 'GET',
        'callback'            => [$elementor_api, 'get_page_data'],
        'permission_callback' => 'mcp_bridge_permission_check',
        'args'                => [
            'id' => [
                'validate_callback' => function ($param) {
                    return is_numeric($param) && (int) $param > 0;
                },
            ],
        ],
    ]);

    // POST /elementor/page/(?P<id>\d+)
    register_rest_route($namespace, '/elementor/page/(?P<id>\\d+)', [
        'methods'             => 'POST',
        'callback'            => function ($request) use ($elementor_api, $backup) {
            $page_id        = (int) $request->get_param('id');
            $json_params    = $request->get_json_params();
            $elementor_data = $json_params['elementor_data'] ?? null;
            $do_backup      = $json_params['backup'] ?? true;

            if ($elementor_data === null) {
                return new WP_Error('missing_data', 'elementor_data is required.', ['status' => 400]);
            }

            // Validate page exists
            $page = get_post($page_id);
            if (!$page || !in_array($page->post_type, ['page', 'post', 'elementor_library'], true)) {
                return new WP_Error('invalid_page', 'Page not found.', ['status' => 404]);
            }

            // Backup if requested
            $backup_id = null;
            if ($do_backup) {
                $backup_id = $backup->create_backup($page_id);
            }

            // Update Elementor data
            $result = $elementor_api->update_page_data($page_id, $elementor_data);

            if (is_wp_error($result)) {
                return $result;
            }

            return rest_ensure_response([
                'success'   => true,
                'backup_id' => $backup_id,
            ]);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // GET /backup/list/(?P<page_id>\d+)
    register_rest_route($namespace, '/backup/list/(?P<page_id>\\d+)', [
        'methods'             => 'GET',
        'callback'            => [$backup, 'list_backups'],
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // POST /backup/restore/(?P<backup_id>[a-zA-Z0-9_]+)
    register_rest_route($namespace, '/backup/restore/(?P<backup_id>[a-zA-Z0-9_]+)', [
        'methods'             => 'POST',
        'callback'            => [$backup, 'restore_backup'],
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);
});

/**
 * Permission callback - require edit_pages capability.
 */
function mcp_bridge_permission_check() {
    if (!current_user_can('edit_pages')) {
        return new WP_Error(
            'rest_forbidden',
            'You do not have permission to access this endpoint.',
            ['status' => 403]
        );
    }
    return true;
}
