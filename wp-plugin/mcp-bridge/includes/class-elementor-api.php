<?php
defined('ABSPATH') || exit;

/**
 * Handles Elementor data read/write operations.
 */
class MCP_Bridge_Elementor_API {

    /**
     * Get Elementor JSON data for a page.
     *
     * @param WP_REST_Request $request
     * @return WP_REST_Response|WP_Error
     */
    public function get_page_data($request) {
        $page_id = (int) $request->get_param('id');

        $page = get_post($page_id);
        if (!$page || !in_array($page->post_type, ['page', 'post', 'elementor_library'], true)) {
            return new WP_Error('invalid_page', 'Page not found.', ['status' => 404]);
        }

        $raw_data = get_post_meta($page_id, '_elementor_data', true);

        if (empty($raw_data)) {
            return rest_ensure_response([
                'elementor_data' => null,
            ]);
        }

        $elementor_data = json_decode($raw_data, true);

        if (json_last_error() !== JSON_ERROR_NONE) {
            return new WP_Error(
                'invalid_elementor_data',
                'Failed to decode Elementor data: ' . json_last_error_msg(),
                ['status' => 500]
            );
        }

        return rest_ensure_response([
            'elementor_data' => $elementor_data,
        ]);
    }

    /**
     * Update Elementor data for a page.
     *
     * @param int   $page_id
     * @param array $elementor_data
     * @return true|WP_Error
     */
    public function update_page_data($page_id, $elementor_data) {
        if (!is_array($elementor_data)) {
            return new WP_Error('invalid_data', 'elementor_data must be an array.', ['status' => 400]);
        }

        // Encode and save - wp_slash is required because update_post_meta strips slashes
        $json = wp_json_encode($elementor_data);
        if ($json === false) {
            return new WP_Error('encode_failed', 'Failed to encode Elementor data.', ['status' => 500]);
        }

        update_post_meta($page_id, '_elementor_data', wp_slash($json));

        // Set edit mode so Elementor knows to render from data
        update_post_meta($page_id, '_elementor_edit_mode', 'builder');

        // Set Elementor version if available
        if (defined('ELEMENTOR_VERSION')) {
            update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
        }

        // Clear Elementor CSS cache for this page
        $this->clear_css_cache($page_id);

        return true;
    }

    /**
     * Clear Elementor CSS cache.
     *
     * @param int $page_id
     */
    private function clear_css_cache($page_id) {
        if (!class_exists('\Elementor\Plugin')) {
            return;
        }

        // Clear page-specific CSS
        if (class_exists('\Elementor\Core\Files\CSS\Post')) {
            $post_css = \Elementor\Core\Files\CSS\Post::create($page_id);
            $post_css->delete();
        }

        // Clear global cache
        if (isset(\Elementor\Plugin::$instance->files_manager)) {
            \Elementor\Plugin::$instance->files_manager->clear_cache();
        }
    }
}
