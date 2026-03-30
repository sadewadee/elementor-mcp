<?php
defined('ABSPATH') || exit;

/**
 * Handles Elementor data backup/restore.
 */
class MCP_Bridge_Backup {

    /**
     * Create a backup of current Elementor data for a page.
     *
     * @param int $page_id
     * @return string|null Backup ID or null if nothing to backup.
     */
    public function create_backup($page_id) {
        $elementor_data = get_post_meta($page_id, '_elementor_data', true);
        $page_settings  = get_post_meta($page_id, '_elementor_page_settings', true);

        if (empty($elementor_data)) {
            return null;
        }

        $backup_id = 'mcp_backup_' . $page_id . '_' . time();

        $backup_data = [
            'page_id'        => $page_id,
            'timestamp'      => gmdate('c'),
            'elementor_data' => $elementor_data,
            'page_settings'  => $page_settings,
        ];

        update_post_meta($page_id, '_' . $backup_id, wp_json_encode($backup_data));

        return $backup_id;
    }

    /**
     * List backups for a page.
     *
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function list_backups($request) {
        $page_id = (int) $request->get_param('page_id');

        $page = get_post($page_id);
        if (!$page) {
            return new WP_Error('invalid_page', 'Page not found.', ['status' => 404]);
        }

        global $wpdb;

        $meta_key_pattern = '_mcp\_backup\_' . intval($page_id) . '\_%';
        $results = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT meta_key, meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key LIKE %s ORDER BY meta_key DESC",
                $page_id,
                $meta_key_pattern
            )
        );

        $backups = [];
        foreach ($results as $row) {
            $data = json_decode($row->meta_value, true);
            if ($data) {
                $backups[] = [
                    'backup_id' => ltrim($row->meta_key, '_'),
                    'page_id'   => $page_id,
                    'timestamp' => $data['timestamp'] ?? 'unknown',
                ];
            }
        }

        return rest_ensure_response($backups);
    }

    /**
     * Restore a backup.
     *
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function restore_backup($request) {
        $backup_id = $request->get_param('backup_id');

        // Extract page_id from backup_id format: mcp_backup_{page_id}_{timestamp}
        if (!preg_match('/^mcp_backup_(\d+)_(\d+)$/', $backup_id, $matches)) {
            return new WP_Error('invalid_backup_id', 'Invalid backup ID format.', ['status' => 400]);
        }

        $page_id  = (int) $matches[1];
        $meta_key = '_' . $backup_id;

        $backup_json = get_post_meta($page_id, $meta_key, true);
        if (empty($backup_json)) {
            return new WP_Error('backup_not_found', 'Backup not found.', ['status' => 404]);
        }

        $backup_data = json_decode($backup_json, true);
        if (!$backup_data || !isset($backup_data['elementor_data'])) {
            return new WP_Error('corrupt_backup', 'Backup data is corrupt.', ['status' => 500]);
        }

        // Create a backup of current state before restoring
        $this->create_backup($page_id);

        // Restore Elementor data (stored as raw JSON string in backup)
        update_post_meta($page_id, '_elementor_data', wp_slash($backup_data['elementor_data']));

        // Restore page settings if present
        if (!empty($backup_data['page_settings'])) {
            update_post_meta($page_id, '_elementor_page_settings', $backup_data['page_settings']);
        }

        // Set edit mode
        update_post_meta($page_id, '_elementor_edit_mode', 'builder');

        // Clear CSS cache
        if (class_exists('\Elementor\Plugin')) {
            if (class_exists('\Elementor\Core\Files\CSS\Post')) {
                $post_css = \Elementor\Core\Files\CSS\Post::create($page_id);
                $post_css->delete();
            }
            if (isset(\Elementor\Plugin::$instance->files_manager)) {
                \Elementor\Plugin::$instance->files_manager->clear_cache();
            }
        }

        return rest_ensure_response([
            'success'  => true,
            'restored' => $backup_id,
            'page_id'  => $page_id,
        ]);
    }
}
