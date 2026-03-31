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

    // ===== Template Endpoints =====

    // GET /elementor/templates
    register_rest_route($namespace, '/elementor/templates', [
        'methods'             => 'GET',
        'callback'            => function ($request) {
            $args = [
                'post_type'      => 'elementor_library',
                'posts_per_page' => 100,
                'post_status'    => 'publish',
            ];

            $type = $request->get_param('type');
            if ($type && $type !== 'all') {
                $args['meta_query'] = [[
                    'key'   => '_elementor_template_type',
                    'value' => $type,
                ]];
            }

            $templates = get_posts($args);
            $result = [];

            foreach ($templates as $template) {
                $result[] = [
                    'id'       => $template->ID,
                    'title'    => $template->post_title,
                    'type'     => get_post_meta($template->ID, '_elementor_template_type', true) ?: 'page',
                    'modified' => $template->post_modified,
                ];
            }

            return rest_ensure_response($result);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // GET /elementor/templates/(?P<id>\d+)
    register_rest_route($namespace, '/elementor/templates/(?P<id>\\d+)', [
        'methods'             => 'GET',
        'callback'            => function ($request) use ($elementor_api) {
            $id = (int) $request->get_param('id');
            $post = get_post($id);

            if (!$post || $post->post_type !== 'elementor_library') {
                return new WP_Error('invalid_template', 'Template not found.', ['status' => 404]);
            }

            $raw_data = get_post_meta($id, '_elementor_data', true);
            $elementor_data = $raw_data ? json_decode($raw_data, true) : null;

            return rest_ensure_response([
                'id'             => $post->ID,
                'title'          => $post->post_title,
                'type'           => get_post_meta($id, '_elementor_template_type', true) ?: 'page',
                'modified'       => $post->post_modified,
                'elementor_data' => $elementor_data,
            ]);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // POST /elementor/templates
    register_rest_route($namespace, '/elementor/templates', [
        'methods'             => 'POST',
        'callback'            => function ($request) use ($elementor_api) {
            $params         = $request->get_json_params();
            $title          = $params['title'] ?? '';
            $type           = $params['type'] ?? 'page';
            $elementor_data = $params['elementor_data'] ?? null;

            if (empty($title)) {
                return new WP_Error('missing_title', 'Title is required.', ['status' => 400]);
            }

            $post_id = wp_insert_post([
                'post_title'  => $title,
                'post_type'   => 'elementor_library',
                'post_status' => 'publish',
            ]);

            if (is_wp_error($post_id)) {
                return $post_id;
            }

            update_post_meta($post_id, '_elementor_template_type', $type);

            if ($elementor_data) {
                $elementor_api->update_page_data($post_id, $elementor_data);
            }

            return rest_ensure_response(['template_id' => $post_id]);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // ===== Settings Endpoints =====

    // GET /elementor/settings
    register_rest_route($namespace, '/elementor/settings', [
        'methods'             => 'GET',
        'callback'            => function () {
            $kit_id = get_option('elementor_active_kit');
            if (!$kit_id) {
                return new WP_Error('no_kit', 'No active Elementor kit found.', ['status' => 404]);
            }

            $page_settings = get_post_meta($kit_id, '_elementor_page_settings', true);
            if (!is_array($page_settings)) {
                $page_settings = [];
            }

            return rest_ensure_response([
                'global_colors'      => $page_settings['system_colors'] ?? [],
                'global_fonts'       => $page_settings['system_typography'] ?? [],
                'theme_settings'     => $page_settings,
                'container_defaults' => $page_settings['container_default_width'] ?? [],
            ]);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // POST /elementor/settings
    register_rest_route($namespace, '/elementor/settings', [
        'methods'             => 'POST',
        'callback'            => function ($request) use ($backup) {
            $params    = $request->get_json_params();
            $settings  = $params['settings'] ?? null;
            $do_backup = $params['backup'] ?? true;

            if (!$settings || !is_array($settings)) {
                return new WP_Error('missing_settings', 'Settings object is required.', ['status' => 400]);
            }

            $kit_id = get_option('elementor_active_kit');
            if (!$kit_id) {
                return new WP_Error('no_kit', 'No active Elementor kit found.', ['status' => 404]);
            }

            $backup_id = null;
            if ($do_backup) {
                $backup_id = $backup->create_backup($kit_id);
            }

            $current = get_post_meta($kit_id, '_elementor_page_settings', true);
            if (!is_array($current)) {
                $current = [];
            }

            $merged = array_merge($current, $settings);
            update_post_meta($kit_id, '_elementor_page_settings', $merged);

            // Clear cache
            if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->files_manager)) {
                \Elementor\Plugin::$instance->files_manager->clear_cache();
            }

            return rest_ensure_response([
                'success'   => true,
                'backup_id' => $backup_id,
            ]);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // ===== Audit Endpoint =====

    // GET /audit
    register_rest_route($namespace, '/audit', [
        'methods'             => 'GET',
        'callback'            => function ($request) {
            $checks_param = $request->get_param('checks');
            $all_checks   = [
                'broken_widgets', 'missing_media', 'unused_media',
                'schema_markup', 'widget_inventory', 'custom_css_report',
                'global_colors_usage',
            ];

            if ($checks_param) {
                $checks = is_array($checks_param) ? $checks_param : explode(',', $checks_param);
            } else {
                $checks = $all_checks;
            }

            $results  = [];
            $critical = 0;
            $warnings = 0;

            // Get all Elementor pages
            $pages = get_posts([
                'post_type'      => ['page', 'post', 'elementor_library'],
                'posts_per_page' => -1,
                'meta_key'       => '_elementor_edit_mode',
                'meta_value'     => 'builder',
            ]);

            // Broken widgets check
            if (in_array('broken_widgets', $checks, true)) {
                $broken = [];
                $registered = [];
                if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->widgets_manager)) {
                    $registered = array_keys(\Elementor\Plugin::$instance->widgets_manager->get_widget_types());
                }

                foreach ($pages as $page) {
                    $data = json_decode(get_post_meta($page->ID, '_elementor_data', true), true);
                    if ($data) {
                        $page_broken = mcp_bridge_find_broken_widgets($data, $registered);
                        if (!empty($page_broken)) {
                            $broken[] = [
                                'page_id' => $page->ID,
                                'title'   => $page->post_title,
                                'widgets' => $page_broken,
                            ];
                            $critical += count($page_broken);
                        }
                    }
                }
                $results['broken_widgets'] = $broken;
            }

            // Widget inventory
            if (in_array('widget_inventory', $checks, true)) {
                $inventory = [];
                foreach ($pages as $page) {
                    $data = json_decode(get_post_meta($page->ID, '_elementor_data', true), true);
                    if ($data) {
                        mcp_bridge_count_widgets($data, $inventory);
                    }
                }
                arsort($inventory);
                $results['widget_inventory'] = $inventory;
            }

            // Missing media
            if (in_array('missing_media', $checks, true)) {
                $missing = [];
                foreach ($pages as $page) {
                    $data = json_decode(get_post_meta($page->ID, '_elementor_data', true), true);
                    if ($data) {
                        $page_missing = mcp_bridge_find_missing_media($data);
                        if (!empty($page_missing)) {
                            $missing[] = [
                                'page_id' => $page->ID,
                                'title'   => $page->post_title,
                                'media'   => $page_missing,
                            ];
                            $warnings += count($page_missing);
                        }
                    }
                }
                $results['missing_media'] = $missing;
            }

            return rest_ensure_response([
                'checks_run' => $checks,
                'results'    => $results,
                'summary'    => [
                    'total_issues' => $critical + $warnings,
                    'critical'     => $critical,
                    'warnings'     => $warnings,
                ],
            ]);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // GET /widget-schemas
    register_rest_route($namespace, '/widget-schemas', [
        'methods'             => 'GET',
        'callback'            => function ($request) {
            if (!class_exists('\Elementor\Plugin') || !isset(\Elementor\Plugin::$instance->widgets_manager)) {
                return new WP_Error('no_elementor', 'Elementor not available.', ['status' => 503]);
            }

            $widget_type = $request->get_param('widget');
            $widgets_manager = \Elementor\Plugin::$instance->widgets_manager;
            $result = [];

            if ($widget_type) {
                // Single widget schema
                $widget = $widgets_manager->get_widget_types($widget_type);
                if (!$widget) {
                    return new WP_Error('not_found', "Widget '$widget_type' not found.", ['status' => 404]);
                }
                $result = mcp_bridge_extract_widget_schema($widget);
            } else {
                // All widgets - return summary with setting keys
                $types = $widgets_manager->get_widget_types();
                foreach ($types as $name => $widget) {
                    $controls = $widget->get_controls();
                    $setting_keys = [];
                    foreach ($controls as $key => $control) {
                        if (strpos($key, '_') === 0 && strpos($key, '__') === false) continue; // skip internal
                        $setting_keys[] = $key;
                    }
                    $result[$name] = [
                        'title' => $widget->get_title(),
                        'icon' => $widget->get_icon(),
                        'categories' => $widget->get_categories(),
                        'settings_count' => count($setting_keys),
                        'key_settings' => array_slice($setting_keys, 0, 20), // top 20 for summary
                    ];
                }
            }

            return rest_ensure_response($result);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
    ]);

    // GET /elementor/page/(?P<id>\d+)/debug
    register_rest_route($namespace, '/elementor/page/(?P<id>\\d+)/debug', [
        'methods'             => 'GET',
        'callback'            => function ($request) {
            $page_id = (int) $request->get_param('id');
            $page = get_post($page_id);

            if (!$page || !in_array($page->post_type, ['page', 'post', 'elementor_library'], true)) {
                return new WP_Error('invalid_page', 'Page not found.', ['status' => 404]);
            }

            $raw_data = get_post_meta($page_id, '_elementor_data', true);
            if (empty($raw_data)) {
                return rest_ensure_response(['debug' => null, 'message' => 'No Elementor data found']);
            }

            $data = json_decode($raw_data, true);
            if (json_last_error() !== JSON_ERROR_NONE) {
                return new WP_Error('parse_error', 'Failed to parse Elementor data: ' . json_last_error_msg(), ['status' => 500]);
            }

            $registered = [];
            if (class_exists('\Elementor\Plugin') && isset(\Elementor\Plugin::$instance->widgets_manager)) {
                $registered = array_keys(\Elementor\Plugin::$instance->widgets_manager->get_widget_types());
            }

            $stats = ['total_elements' => 0, 'containers' => 0, 'widgets' => 0, 'max_depth' => 0, 'widget_types' => []];
            $annotated = mcp_bridge_annotate_elements($data, $registered, $stats, 0);

            return rest_ensure_response([
                'page_id' => $page_id,
                'title' => $page->post_title,
                'stats' => $stats,
                'annotated_tree' => $annotated,
                'raw_meta' => [
                    '_elementor_edit_mode' => get_post_meta($page_id, '_elementor_edit_mode', true),
                    '_elementor_version' => get_post_meta($page_id, '_elementor_version', true),
                    '_elementor_template_type' => get_post_meta($page_id, '_elementor_template_type', true),
                ],
            ]);
        },
        'permission_callback' => 'mcp_bridge_permission_check',
        'args' => [
            'id' => [
                'validate_callback' => function ($param) {
                    return is_numeric($param) && (int) $param > 0;
                },
            ],
        ],
    ]);
});

// ===== Audit Helper Functions =====

function mcp_bridge_find_broken_widgets($elements, $registered) {
    $broken = [];
    foreach ($elements as $element) {
        if (isset($element['elType']) && $element['elType'] === 'widget') {
            $widget_type = $element['widgetType'] ?? '';
            if ($widget_type && !in_array($widget_type, $registered, true)) {
                $broken[] = $widget_type;
            }
        }
        if (!empty($element['elements'])) {
            $broken = array_merge($broken, mcp_bridge_find_broken_widgets($element['elements'], $registered));
        }
    }
    return $broken;
}

function mcp_bridge_count_widgets($elements, &$inventory) {
    foreach ($elements as $element) {
        if (isset($element['elType']) && $element['elType'] === 'widget') {
            $type = $element['widgetType'] ?? 'unknown';
            $inventory[$type] = ($inventory[$type] ?? 0) + 1;
        }
        if (!empty($element['elements'])) {
            mcp_bridge_count_widgets($element['elements'], $inventory);
        }
    }
}

function mcp_bridge_find_missing_media($elements) {
    $missing = [];
    foreach ($elements as $element) {
        if (isset($element['settings']['image']['id'])) {
            $media_id = (int) $element['settings']['image']['id'];
            if ($media_id > 0 && !wp_attachment_is('image', $media_id)) {
                $missing[] = [
                    'media_id' => $media_id,
                    'widget'   => $element['widgetType'] ?? 'unknown',
                ];
            }
        }
        if (!empty($element['elements'])) {
            $missing = array_merge($missing, mcp_bridge_find_missing_media($element['elements']));
        }
    }
    return $missing;
}

/**
 * Extract detailed schema from an Elementor widget.
 */
function mcp_bridge_extract_widget_schema($widget) {
    $controls = $widget->get_controls();
    $schema = [
        'name' => $widget->get_name(),
        'title' => $widget->get_title(),
        'icon' => $widget->get_icon(),
        'categories' => $widget->get_categories(),
        'controls' => [],
    ];

    foreach ($controls as $key => $control) {
        $info = [
            'type' => $control['type'] ?? 'unknown',
            'label' => $control['label'] ?? '',
        ];

        if (isset($control['default'])) {
            $info['default'] = $control['default'];
        }
        if (isset($control['options'])) {
            $info['options'] = $control['options'];
        }
        if (isset($control['selector'])) {
            $info['selector'] = $control['selector'];
        }
        if (isset($control['condition'])) {
            $info['condition'] = $control['condition'];
        }

        $schema['controls'][$key] = $info;
    }

    return $schema;
}

/**
 * Annotate Elementor elements with debug info.
 */
function mcp_bridge_annotate_elements($elements, $registered, &$stats, $depth) {
    $result = [];
    $stats['max_depth'] = max($stats['max_depth'], $depth);

    foreach ($elements as $element) {
        $stats['total_elements']++;
        $el_type = $element['elType'] ?? 'unknown';
        $widget_type = $element['widgetType'] ?? null;

        $annotation = [
            'id' => $element['id'] ?? 'no-id',
            'elType' => $el_type,
            'depth' => $depth,
        ];

        if ($el_type === 'container') {
            $stats['containers']++;
            $annotation['layout'] = [
                'content_width' => $element['settings']['content_width'] ?? 'default',
                'flex_direction' => $element['settings']['flex_direction'] ?? 'default',
                'flex_wrap' => $element['settings']['flex_wrap'] ?? 'default',
            ];
        }

        if ($el_type === 'widget' && $widget_type) {
            $stats['widgets']++;
            $stats['widget_types'][$widget_type] = ($stats['widget_types'][$widget_type] ?? 0) + 1;
            $annotation['widgetType'] = $widget_type;
            $annotation['is_registered'] = in_array($widget_type, $registered, true);

            // Summarize key settings (non-default, non-empty)
            $key_settings = [];
            $settings = $element['settings'] ?? [];
            foreach ($settings as $key => $value) {
                if ($value === '' || $value === null || $value === [] || $value === false) continue;
                if (strpos($key, '__') === 0) continue; // skip internal
                $key_settings[$key] = is_array($value) ? '(object)' : (is_string($value) && strlen($value) > 80 ? substr($value, 0, 80) . '...' : $value);
            }
            $annotation['settings_summary'] = $key_settings;
        }

        if (!empty($element['elements'])) {
            $annotation['children'] = mcp_bridge_annotate_elements($element['elements'], $registered, $stats, $depth + 1);
        } else {
            $annotation['children'] = [];
        }

        $result[] = $annotation;
    }

    return $result;
}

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
