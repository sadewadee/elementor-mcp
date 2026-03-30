<?php
defined('ABSPATH') || exit;

/**
 * Scans site capabilities for MCP server.
 */
class MCP_Bridge_Capabilities {

    /**
     * Return site capabilities.
     *
     * @param WP_REST_Request $request
     * @return WP_REST_Response
     */
    public function get_capabilities($request) {
        global $wp_version;

        // Determine Elementor Pro variant
        $pro_variant = null;
        $pro_version = null;

        if (defined('ELEMENTOR_PRO_VERSION')) {
            $pro_variant = 'pro';
            $pro_version = ELEMENTOR_PRO_VERSION;
        }

        // Check for pro-elements fork
        if (function_exists('is_plugin_active') && is_plugin_active('pro-elements/pro-elements.php')) {
            $pro_variant = 'pro-elements';
            if (defined('PRO_ELEMENTS_VERSION')) {
                $pro_version = PRO_ELEMENTS_VERSION;
            }
        } elseif (defined('PRO_ELEMENTS_VERSION')) {
            $pro_variant = 'pro-elements';
            $pro_version = PRO_ELEMENTS_VERSION;
        }

        // Get available widgets
        $available_widgets = [];
        if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->widgets_manager)) {
            $widget_types = \Elementor\Plugin::$instance->widgets_manager->get_widget_types();
            $available_widgets = array_keys($widget_types);
        }

        // Get active plugins
        $active_plugins = get_option('active_plugins', []);

        // Get theme
        $theme = wp_get_theme();

        // Get supported post types
        $post_types = get_post_types(['public' => true], 'names');

        return rest_ensure_response([
            'wp_version'        => $wp_version,
            'php_version'       => phpversion(),
            'elementor_version' => defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : null,
            'pro_variant'       => $pro_variant,
            'pro_version'       => $pro_version,
            'theme'             => $theme->get_stylesheet(),
            'active_plugins'    => array_values($active_plugins),
            'available_widgets' => $available_widgets,
            'post_types'        => array_values($post_types),
        ]);
    }
}
