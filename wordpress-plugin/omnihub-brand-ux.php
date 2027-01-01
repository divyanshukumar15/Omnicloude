<?php
/**
 * Plugin Name: OmniHub Brand & UX Polish
 * Description: Companion mu-plugin for OmniHub Daily: responsive brand styling for job cards,
 *              clean self-excluding Related Updates shortcode, favicon.ico 404 fix (when Site Icon
 *              is set), and better empty-category guidance.
 * Version:     1.0.0
 * License:     Apache-2.0
 *
 * Install as a must-use plugin: copy to wp-content/mu-plugins/omnihub-brand-ux.php.
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * 1. Redirect /favicon.ico requests to the configured WordPress Site Icon to eliminate 404 noise.
 */
add_action('template_redirect', function () {
    $uri = isset($_SERVER['REQUEST_URI']) ? parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) : '';
    if ($uri !== '/favicon.ico') {
        return;
    }
    $icon_url = get_site_icon_url(32);
    if ($icon_url) {
        wp_safe_redirect($icon_url, 301);
        exit;
    }
}, 1);

/**
 * 2. Brand-grade, mobile-first styling for OmniHub job notification articles.
 */
add_action('wp_head', function () {
    if (!is_singular('post') && !is_archive() && !is_home()) {
        return;
    }
    ?>
<style id="omnihub-brand-ux">
.omnihub-govjob-notification {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans", sans-serif;
    line-height: 1.65;
    color: #1f2328;
}
.omnihub-govjob-notification h2 {
    margin: 24px 0 10px;
    padding-bottom: 6px;
    border-bottom: 2px solid #e6edf5;
    font-size: 1.2rem;
    color: #0b2a5b;
}
.omnihub-govjob-notification table {
    width: 100%;
    border-collapse: collapse;
    margin: 0 0 16px;
    font-size: 0.95rem;
    display: block;
    overflow-x: auto;
}
.omnihub-govjob-notification th,
.omnihub-govjob-notification td {
    border: 1px solid #d8dee6;
    padding: 9px 12px;
    text-align: left;
    vertical-align: top;
}
.omnihub-govjob-notification th {
    background: #f4f7fb;
    color: #0b2a5b;
    font-weight: 600;
    min-width: 140px;
}
.omnihub-applications-closed {
    border-left: 4px solid #9a6700;
    background: #fff8c5;
    padding: 10px 14px;
    border-radius: 6px;
    color: #5c3d00;
}
.omnihub-pdf-archived {
    color: #57606a;
}
.omnihub-accordion {
    background: #fafbfc;
}
.omnihub-accordion[open] {
    background: #ffffff;
}
.omnihub-accordion summary {
    color: #0b2a5b;
    list-style-position: inside;
}
.omnihub-related-updates {
    margin: 24px 0 0;
    padding: 14px 16px;
    border: 1px solid #d8dee6;
    border-radius: 8px;
    background: #f7f9fc;
}
.omnihub-related-updates h3 {
    margin: 0 0 10px;
    font-size: 1.05rem;
    color: #0b2a5b;
}
.omnihub-related-updates ul {
    margin: 0;
    padding-left: 18px;
}
.omnihub-related-updates li {
    margin: 0 0 6px;
}
.omnihub-related-meta {
    font-size: 0.85rem;
    color: #57606a;
    margin-left: 6px;
}
</style>
    <?php
}, 20);

/**
 * 3. Self-excluding Related Updates block: matches same source/organization meta or category,
 *    never includes the current post, and never outputs an ugly "No related posts" message.
 *    Usage: [omnihub_related_jobs limit="5"]
 */
function omnihub_render_related_jobs($limit = 5) {
    $post_id = get_queried_object_id();
    if (!$post_id) {
        return '';
    }
    $limit = max(1, min(10, (int) $limit));
    $exclude = array($post_id);
    $found = array();

    $source_id = get_post_meta($post_id, 'omnihub_source_id', true);
    if (is_string($source_id) && $source_id !== '') {
        $q = new WP_Query(array(
            'post_type'      => 'post',
            'post_status'    => 'publish',
            'posts_per_page' => $limit,
            'post__not_in'   => $exclude,
            'no_found_rows'  => true,
            'meta_query'     => array(
                array(
                    'key'     => 'omnihub_source_id',
                    'value'   => $source_id,
                    'compare' => '=',
                ),
            ),
        ));
        foreach ($q->posts as $p) {
            $found[$p->ID] = $p;
            $exclude[] = $p->ID;
        }
        wp_reset_postdata();
    }

    $remaining = $limit - count($found);
    if ($remaining > 0) {
        $cat_ids = wp_get_post_categories($post_id, array('fields' => 'ids'));
        if (!empty($cat_ids)) {
            $q2 = new WP_Query(array(
                'post_type'      => 'post',
                'post_status'    => 'publish',
                'posts_per_page' => $remaining,
                'post__not_in'   => $exclude,
                'category__in'   => $cat_ids,
                'no_found_rows'  => true,
            ));
            foreach ($q2->posts as $p) {
                $found[$p->ID] = $p;
            }
            wp_reset_postdata();
        }
    }

    if (empty($found)) {
        return '';
    }

    $items = '';
    foreach ($found as $p) {
        $title = esc_html(get_the_title($p->ID));
        $url   = esc_url(get_permalink($p->ID));
        $date  = esc_html(get_the_date('d M Y', $p->ID));
        $items .= "<li><a href=\"{$url}\">{$title}</a><span class=\"omnihub-related-meta\">({$date})</span></li>";
    }
    return "<section class=\"omnihub-related-updates\" aria-label=\"Related Updates\"><h3>Related Updates</h3><ul>{$items}</ul></section>";
}

add_shortcode('omnihub_related_jobs', function ($atts) {
    $atts = shortcode_atts(array('limit' => 5), $atts, 'omnihub_related_jobs');
    return omnihub_render_related_jobs($atts['limit']);
});

/**
 * 4. Helpful empty-category fallback instead of raw default WordPress "Nothing Found" text.
 */
add_action('loop_no_results', function () {
    if (!is_category()) {
        return;
    }
    $cat = single_cat_title('', false);
    $home = esc_url(home_url('/'));
    echo '<div class="omnihub-related-updates" style="margin-top:16px;">';
    echo '<h3>Abhi ' . esc_html($cat) . ' mein naya update uplabdh nahi hai</h3>';
    echo '<p style="margin:0 0 8px;">Naye official notifications verify hote hi yahan publish kiye jaate hain.</p>';
    echo '<p style="margin:0;"><a href="' . $home . '">Saare Latest Verified Updates Dekhein &rarr;</a></p>';
    echo '</div>';
});
