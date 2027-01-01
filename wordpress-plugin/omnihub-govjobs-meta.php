<?php
/**
 * Plugin Name: OmniHub GovJobs Publishing Meta
 * Description: Registers the OmniHub publishing identity post meta (REST-visible) and lets the publisher
 *              query posts by it, so re-runs update the existing post instead of creating duplicates.
 * Version:     1.1.0
 * License:     Apache-2.0
 *
 * Install as a must-use plugin: copy this file to wp-content/mu-plugins/omnihub-govjobs-meta.php
 * (or zip it as a normal plugin). Without it WordPress silently drops unregistered meta on REST writes.
 */

if (!defined('ABSPATH')) {
    exit;
}

const OMNIHUB_META_KEYS = array(
    'omnihub_external_identity',
    'omnihub_canonical_source_url',
    'omnihub_official_pdf_url',
    'omnihub_source_id',
    'omnihub_recruitment_id',
    'omnihub_job_id',
    'omnihub_payload_hash',
    'omnihub_document_identity',
    'omnihub_advertisement_number',
    'omnihub_advt_norm',
    'omnihub_source_pdf_url',
    'omnihub_source_url_norm',
    'omnihub_secondary_key',
    'omnihub_content_hash',
    'omnihub_evidence_hash',
);

/** REST query param => meta key (exact match filters for GET /wp-json/wp/v2/posts). */
const OMNIHUB_QUERYABLE = array(
    'omnihub_external_identity' => 'omnihub_external_identity',
    'omnihub_document_identity' => 'omnihub_document_identity',
    'omnihub_advt_norm'         => 'omnihub_advt_norm',
    'omnihub_source_url_norm'   => 'omnihub_source_url_norm',
    'omnihub_secondary_key'     => 'omnihub_secondary_key',
);

add_action('init', function () {
    foreach (OMNIHUB_META_KEYS as $key) {
        register_post_meta('post', $key, array(
            'type'              => 'string',
            'single'            => true,
            'show_in_rest'      => true,
            'sanitize_callback' => 'sanitize_text_field',
            'auth_callback'     => function () {
                return current_user_can('edit_posts');
            },
        ));
    }
});

add_filter('rest_post_query', function ($args, $request) {
    $meta_query = array();
    foreach (OMNIHUB_QUERYABLE as $param => $meta_key) {
        $value = $request->get_param($param);
        if (is_string($value) && $value !== '') {
            $meta_query[] = array(
                'key'     => $meta_key,
                'value'   => sanitize_text_field($value),
                'compare' => '=',
            );
        }
    }
    if (!empty($meta_query)) {
        if (!current_user_can('edit_posts')) {
            return $args; // identity lookups are for the authenticated publisher only
        }
        $meta_query['relation'] = 'AND';
        $args['meta_query'] = isset($args['meta_query']) ? array_merge($args['meta_query'], $meta_query) : $meta_query;
    }
    return $args;
}, 10, 2);


/**
 * Admin-only (disabled by default): hand the OmniHub publisher the Google service-account key that
 * the Instant Indexing plugin already stores (option rank-math-options-instant-indexing / json_key).
 *
 * Security: Returning a private key over REST is high-risk. This endpoint is DISABLED unless the
 * site owner explicitly defines:
 *   define('OMNIHUB_ALLOW_INDEXING_KEY_ENDPOINT', true);
 * in wp-config.php, AND the request arrives over HTTPS with manage_options capability.
 * Prefer storing a least-privilege service account key directly in the app server's secret store.
 */
add_action('rest_api_init', function () {
    register_rest_route('omnihub/v1', '/indexing-key', array(
        'methods'             => 'GET',
        'permission_callback' => function () {
            if (!defined('OMNIHUB_ALLOW_INDEXING_KEY_ENDPOINT') || OMNIHUB_ALLOW_INDEXING_KEY_ENDPOINT !== true) {
                return new WP_Error(
                    'omnihub_indexing_key_disabled',
                    'The indexing-key REST endpoint is disabled by default. Prefer configuring GOOGLE_INDEXING_SA_JSON/FILE directly on the server.',
                    array('status' => 403)
                );
            }
            if (!is_ssl()) {
                return new WP_Error(
                    'omnihub_https_required',
                    'HTTPS is required to access the indexing-key endpoint.',
                    array('status' => 403)
                );
            }
            return current_user_can('manage_options');
        },
        'callback'            => function () {
            $settings = get_option('rank-math-options-instant-indexing', array());
            $raw = is_array($settings) && !empty($settings['json_key']) ? $settings['json_key'] : '';
            if (!$raw) {
                $old = get_option('giapi_settings', array());
                $raw = is_array($old) && !empty($old['json_key']) ? $old['json_key'] : '';
            }
            $key = $raw ? json_decode($raw, true) : null;
            if (!is_array($key) || empty($key['client_email']) || empty($key['private_key'])) {
                return new WP_Error('omnihub_no_indexing_key', 'No Google service-account key is saved in Instant Indexing.', array('status' => 404));
            }
            $response = rest_ensure_response(array(
                'client_email' => $key['client_email'],
                'private_key'  => $key['private_key'],
            ));
            $response->header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
            $response->header('Pragma', 'no-cache');
            $response->header('X-Content-Type-Options', 'nosniff');
            return $response;
        },
    ));
});
