<?php
/**
 * Plugin Name: OmniHub Brand & UX Polish
 * Description: Companion mu-plugin for OmniHub Daily v6 (Bharat Command): unified flagship design tokens,
 *              HTTPS security headers (HSTS, nosniff, Referrer-Policy), HTTPS author URL guard,
 *              header logo guard, clean archive & post polish, interactive 2-column Age Calculator,
 *              zero-upload Photo & Signature KB Resizer, zero-login Saved Jobs & Deadline Tracker,
 *              interactive offline document checklist, Rank Math breadcrumbs, JobPosting + FAQPage JSON-LD,
 *              free IndexNow instant indexing ping, favicon.ico 301 fallback, and empty-category guidance.
 * Version:     1.9.0
 * License:     Apache-2.0
 *
 * Install as a must-use plugin: copy to wp-content/mu-plugins/omnihub-brand-ux.php.
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * 0. Security headers (HSTS, nosniff, Referrer-Policy, X-Frame-Options, Permissions-Policy) + force HTTPS on author profile URLs.
 */
add_action('send_headers', function () {
    if (is_ssl() && !headers_sent()) {
        header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header('X-Frame-Options: SAMEORIGIN');
        header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
    }
});

add_filter('get_the_author_url', function ($url) {
    if (is_string($url) && stripos($url, 'http://omnihubdaily.com') === 0) {
        return 'https://' . substr($url, 7);
    }
    return $url;
});

add_filter('get_the_author_meta', function ($value, $field) {
    if ($field === 'user_url' && is_string($value) && stripos($value, 'http://omnihubdaily.com') === 0) {
        return 'https://' . substr($value, 7);
    }
    return $value;
}, 10, 2);

/**
 * 0a. Defense-in-depth PDF ligature sanitizer (prevents stray Ɵ/ɵ/ﬁ/ﬂ/ﬀ/ﬃ/ﬄ in rendered titles or image alt text).
 */
if (!function_exists('omnihub_normalize_ligatures')) {
    function omnihub_normalize_ligatures($s) {
        if (!is_string($s) || $s === '') {
            return $s;
        }
        return str_replace(
            array("\u{019f}", "\u{0275}", "\u{019e}", "\u{fb01}", "\u{fb02}", "\u{fb00}", "\u{fb03}", "\u{fb04}", "\u{fffd}"),
            array('ti', 'ti', 'ti', 'fi', 'fl', 'ff', 'ffi', 'ffl', ''),
            $s
        );
    }
}

add_filter('wp_get_attachment_image_attributes', function ($attr) {
    if (isset($attr['alt']) && is_string($attr['alt'])) {
        $attr['alt'] = omnihub_normalize_ligatures($attr['alt']);
    }
    if (isset($attr['title']) && is_string($attr['title'])) {
        $attr['title'] = omnihub_normalize_ligatures($attr['title']);
    }
    return $attr;
}, 20);

add_filter('the_title', function ($title) {
    if (is_admin() || !is_string($title)) {
        return $title;
    }
    return omnihub_normalize_ligatures($title);
}, 20);

/**
 * 0b. Crisp full-resolution 16:9 featured images (stops blurry 768px upscaling on 3x mobile screens).
 */
add_filter('post_thumbnail_size', function ($size) {
    if (is_admin()) {
        return $size;
    }
    if (is_archive() || is_home() || is_search() || is_singular('post')) {
        return 'full';
    }
    return $size;
}, 20);

add_filter('jpeg_quality', function () {
    return 92;
});

/**
 * 1. Redirect /favicon.ico requests to the configured WordPress Site Icon (fallback when no static file).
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
 * 2. Unified v6 flagship brand tokens & global layout polish (loads on front page, pages, posts, archives, search).
 */
add_action('wp_head', function () {
    if (!is_front_page() && !is_home() && !is_singular() && !is_archive() && !is_search()) {
        return;
    }
    ?>
<style id="omnihub-brand-ux">
:root {
    --oh-navy: #071936;
    --oh-navy-mid: #0C2B5E;
    --oh-navy-deep: #040F22;
    --oh-royal: #1D4ED8;
    --oh-orange: #FF5A1F;
    --oh-green: #059669;
    --oh-violet: #6D28D9;
    --oh-red: #DC2626;
    --oh-amber: #B45309;
    --oh-bg: #F1F5F9;
    --oh-surface: #FFFFFF;
    --oh-text: #0F172A;
    --oh-muted: #64748B;
    --oh-line: #E2E8F0;
}
.custom-logo-link img,
.site-branding img.custom-logo,
.site-logo img {
    max-height: 42px !important;
    width: auto !important;
    height: auto !important;
    object-fit: contain;
    vertical-align: middle;
}
/* Remove empty Kadence banner & outer white box on OmniHub Tool Pages (Age Calc, Photo Resizer, Saved Jobs) */
.page-id-1936 .entry-hero,
.page-id-1936 .entry-header,
body.ohd-tool-page .entry-hero,
body.ohd-tool-page .entry-header {
    display: none !important;
}
.page-id-1936 .content-area,
body.ohd-tool-page .content-area {
    margin: 18px auto 40px !important;
    background: transparent !important;
}
.page-id-1936 .entry,
.page-id-1936 .content-bg,
.page-id-1936 .site-main,
.page-id-1936 .content-wrap,
.page-id-1936 .entry-content-wrap,
body.ohd-tool-page .entry,
body.ohd-tool-page .content-bg,
body.ohd-tool-page .site-main,
body.ohd-tool-page .content-wrap,
body.ohd-tool-page .entry-content-wrap {
    background: transparent !important;
    box-shadow: none !important;
    border: 0 !important;
    padding: 0 !important;
}
.page-id-1936 .ohd-age-shell,
body.ohd-tool-page .ohd-tool-shell {
    max-width: 1020px !important;
}
/* Interactive Document Checklist on Offline / Walk-In posts */
.ohd-doc-prog{display:inline-flex;align-items:center;gap:6px;background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;border-radius:999px;padding:4px 12px;font-size:12.5px;font-weight:700;margin:4px 0 10px}
.ohd-doc-prog.done{background:#ECFDF5;color:#047857;border-color:#A7F3D0}
.omnihub-doc-checklist{list-style:none!important;padding:0!important;margin:0 0 18px!important;display:grid;gap:8px}
.omnihub-doc-checklist li{background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:10px 12px;line-height:1.5;transition:background .12s,border-color .12s}
.omnihub-doc-checklist li.is-checked{background:#ECFDF5;border-color:#A7F3D0;color:#065F46}
.omnihub-doc-checklist li label{display:flex;align-items:flex-start;gap:10px;cursor:pointer;margin:0}
.omnihub-doc-checklist li input[type="checkbox"]{margin-top:4px;width:18px;height:18px;accent-color:#059669;flex-shrink:0;cursor:pointer}
/* Remove lonely single-sided Previous post divider, empty entry-footer & duplicate Kadence Similar Posts */
.single-post .post-navigation,
.single-post nav.navigation.post-navigation,
.single-post footer.entry-footer,
.single-post .entry-related,
.single-post .entry-related-inner-content,
.single-post .kadence-related-posts {
    display: none !important;
}
/* Fix Kadence 2:3/3:2 crop on 16:9 OmniHub Daily featured banners (mobile & desktop) */
.loop-entry .post-thumbnail,
.post-thumbnail.kadence-thumbnail-ratio-2-3,
.post-thumbnail.kadence-thumbnail-ratio-16-9,
.single-post .post-thumbnail.article-post-thumbnail {
    position: relative !important;
    padding-bottom: 0 !important;
    height: auto !important;
    width: 100% !important;
    display: block !important;
    background: #071936 !important;
    overflow: hidden !important;
}
.single-post .post-thumbnail.article-post-thumbnail {
    border-radius: 14px !important;
    margin: 0 0 18px !important;
    box-shadow: 0 6px 20px rgba(7, 25, 54, .1);
}
.post-thumbnail .post-thumbnail-inner,
.post-thumbnail.kadence-thumbnail-ratio-2-3 .post-thumbnail-inner,
.post-thumbnail.article-post-thumbnail .post-thumbnail-inner {
    position: static !important;
    padding-bottom: 0 !important;
    height: auto !important;
    width: 100% !important;
    display: block !important;
}
.post-thumbnail img,
.post-thumbnail .post-thumbnail-inner img,
.loop-entry .post-thumbnail img,
.single-post .post-thumbnail img {
    position: static !important;
    top: auto !important;
    left: auto !important;
    width: 100% !important;
    height: auto !important;
    max-width: 100% !important;
    aspect-ratio: 16 / 9 !important;
    object-fit: contain !important;
    object-position: center !important;
    display: block !important;
    transform: none !important;
}
.archive .loop-entry.entry,
.search .loop-entry.entry {
    border-radius: 14px !important;
    overflow: hidden !important;
    border: 1px solid var(--oh-line) !important;
    box-shadow: 0 4px 16px rgba(7, 25, 54, .06) !important;
    background: #FFFFFF !important;
}
.archive .loop-entry .entry-content-wrap,
.search .loop-entry .entry-content-wrap {
    padding: 16px 18px 20px !important;
}
.omnihub-govjob-notification {
    font-family: Inter, "Noto Sans", "Noto Sans Devanagari", system-ui, -apple-system, sans-serif;
    line-height: 1.65;
    color: var(--oh-text);
}
.omnihub-govjob-notification .omnihub-applications-closed {
    border: 1px solid #FCD34D;
    border-left: 4px solid var(--oh-amber);
    background: #FFFBEB;
    padding: 10px 14px;
    border-radius: 10px;
    color: #78350F;
}
.omnihub-accordion {
    background: #F8FAFC;
    border: 1px solid var(--oh-line);
    border-radius: 10px;
    transition: background .15s;
}
.omnihub-accordion[open] {
    background: #FFFFFF;
}
.omnihub-accordion summary {
    color: var(--oh-navy);
    list-style-position: inside;
    min-height: 28px;
}
.omnihub-empty-cat {
    background: #FFFFFF;
    border: 1px solid var(--oh-line);
    border-left: 4px solid var(--oh-royal);
    border-radius: 14px;
    padding: 20px;
    margin: 18px 0;
    box-shadow: 0 4px 16px rgba(15, 23, 42, .05);
}
.omnihub-empty-cat h3 {
    margin: 0 0 8px;
    color: var(--oh-navy);
    font-size: 1.15rem;
}
.omnihub-empty-links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 12px;
}
.omnihub-empty-links a {
    display: inline-block;
    padding: 8px 14px;
    border-radius: 999px;
    background: #EFF6FF;
    color: var(--oh-royal);
    font-weight: 600;
    font-size: 0.9rem;
    text-decoration: none;
    border: 1px solid #BFDBFE;
}
.omnihub-empty-links a:hover {
    background: var(--oh-royal);
    color: #FFFFFF;
}
.archive .entry.loop-entry,
.search .entry.loop-entry {
    border-radius: 14px;
    border: 1px solid var(--oh-line);
    background: #FFFFFF;
    box-shadow: 0 2px 12px rgba(15, 23, 42, .04);
}
/* Modern structured footer */
.ohd-footer-wrap {
    max-width: 1180px;
    margin: 0 auto;
    padding: 36px 20px 22px;
    color: #CBD5E1;
    font-family: Inter, "Noto Sans", system-ui, sans-serif;
}
.ohd-footer-grid {
    display: grid;
    grid-template-columns: 1.5fr 1fr 1fr;
    gap: 28px;
    padding-bottom: 24px;
    border-bottom: 1px solid rgba(255, 255, 255, .12);
}
.ohd-footer-wrap h4 {
    color: #FFFFFF !important;
    font-size: 15px !important;
    font-weight: 700 !important;
    margin: 0 0 12px !important;
    letter-spacing: .2px;
}
.ohd-footer-brand p {
    margin: 8px 0 0;
    font-size: 13.5px;
    line-height: 1.6;
    color: #94A3B8;
}
.ohd-footer-badge {
    display: inline-block;
    margin-top: 12px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(5, 150, 105, .2);
    border: 1px solid rgba(52, 211, 153, .35);
    color: #6EE7B7;
    font-size: 12px;
    font-weight: 600;
}
.ohd-footer-links {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
}
.ohd-footer-links a {
    color: #CBD5E1 !important;
    text-decoration: none !important;
    font-size: 14px;
    transition: color .15s;
}
.ohd-footer-links a:hover {
    color: #FDBA74 !important;
}
.ohd-footer-bottom {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
    padding-top: 16px;
    font-size: 12.5px;
    color: #94A3B8;
}
.site-footer .site-middle-footer-wrap,
.site-footer .site-bottom-footer-wrap {
    display: none !important;
}
@media (max-width: 768px) {
    .ohd-footer-grid {
        grid-template-columns: 1fr;
        gap: 20px;
    }
    .ohd-footer-wrap {
        padding: 28px 16px 84px;
    }
}
</style>
    <?php
}, 20);

/**
 * 3. Clean 3-column OmniHub Daily v6 footer replacing sparse default Kadence bar.
 */
function omnihub_brand_logo_svg($size = 28) {
    $s = (int) $size;
    return '<svg width="' . $s . '" height="' . $s . '" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="flex-shrink:0;vertical-align:middle">'
        . '<rect width="40" height="40" rx="11" fill="#071936"/>'
        . '<path d="M20 6L32 11.2V20.2C32 27.2 26.8 32.1 20 34.4C13.2 32.1 8 27.2 8 20.2V11.2L20 6Z" fill="#0F3A7A" stroke="#FF5A1F" stroke-width="2"/>'
        . '<path d="M14.2 20.4L18.2 24.4L26.2 15.8" stroke="#10B981" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>'
        . '</svg>';
}

function omnihub_render_v6_footer() {
    $cl = function ($slug, $label) {
        $t = get_category_by_slug($slug);
        return $t ? '<li><a href="' . esc_url(get_category_link($t)) . '">' . esc_html($label) . '</a></li>' : '';
    };
    $pl = function ($slug, $label) {
        $p = get_page_by_path($slug);
        return $p ? '<li><a href="' . esc_url(get_permalink($p)) . '">' . esc_html($label) . '</a></li>' : '';
    };
    return '<div class="ohd-footer-wrap" id="ohd-v5-footer">'
        . '<div class="ohd-footer-grid">'
        . '<div class="ohd-footer-brand">'
        . '<h4 style="display:flex;align-items:center;gap:8px">' . omnihub_brand_logo_svg(28) . '<span>OmniHub<span style="color:#FF5A1F">Daily</span></span></h4>'
        . '<p>Official .gov.in aur .nic.in notification PDFs se verify kiye gaye Sarkari Naukri, Result, Answer Key aur Admit Card updates &mdash; zero clickbait, zero login wall, zero fake dates.</p>'
        . '<span class="ohd-footer-badge">&#10003; Independent Verified Portal</span>'
        . '</div>'
        . '<div><h4>Quick Sections</h4><ul class="ohd-footer-links">'
        . $cl('latest-jobs', 'Latest Jobs')
        . $cl('result', 'Result Out')
        . $cl('answer-key', 'Answer Key')
        . $cl('admit-card', 'Admit Card')
        . $cl('bihar-jobs', 'Bihar Jobs')
        . $cl('staff-selection-commission', 'SSC Updates')
        . $pl('age-calculator', 'Age Calculator')
        . $pl('photo-resizer', 'Photo & Sig Resizer')
        . $pl('saved-jobs', 'Saved Jobs Tracker')
        . '</ul></div>'
        . '<div><h4>Trust &amp; Legal</h4><ul class="ohd-footer-links">'
        . $pl('about', 'About Us')
        . $pl('editorial-policy', 'Editorial Policy (How We Verify)')
        . $pl('corrections', 'Corrections / Galti Sudhaar')
        . $pl('disclaimer', 'Disclaimer')
        . $pl('privacy-policy', 'Privacy Policy')
        . $pl('contact', 'Contact')
        . '</ul></div>'
        . '</div>'
        . '<div class="ohd-footer-bottom">'
        . '<span>&copy; ' . esc_html(gmdate('Y')) . ' OmniHub Daily &middot; Sabse Pehle, Sabse Sahi</span>'
        . '<span>Independent informational site &mdash; not affiliated with any government agency.</span>'
        . '</div></div>';
}

add_action('kadence_before_footer_close', function () {
    echo omnihub_render_v6_footer();
});
// Fallback if theme hook differs — render once via wp_footer inside JS replacement into .site-footer.
add_action('wp_footer', function () {
    $html = omnihub_render_v6_footer();
    ?>
<script>
(function(){
  if (document.getElementById('ohd-v5-footer')) return;
  var f = document.getElementById('colophon') || document.querySelector('footer.site-footer, .site-footer');
  if (!f) return;
  var d = document.createElement('div');
  d.innerHTML = <?php echo wp_json_encode($html); ?>;
  f.appendChild(d.firstElementChild);
})();
</script>
    <?php
}, 90);

/**
 * 4. Self-excluding Related Updates shortcode ([omnihub_related_jobs limit="5"]).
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
            'meta_query'     => array(array('key' => 'omnihub_source_id', 'value' => $source_id, 'compare' => '=')),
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
 * 5. Helpful empty-category fallback for standard WP & Kadence themes.
 */
function omnihub_render_empty_category_card($query = null) {
    static $rendered = false;
    global $wp_query;
    if ($rendered || !is_category()) {
        return;
    }
    if ($query instanceof WP_Query && $query !== $wp_query) {
        return;
    }
    if ($wp_query && (int) $wp_query->post_count > 0) {
        return;
    }
    $rendered = true;
    $cat = single_cat_title('', false);
    $quick = array(array('Result Out', 'result'), array('Answer Keys', 'answer-key'), array('Bihar Jobs', 'bihar-jobs'));
    $links = '<a href="' . esc_url(home_url('/')) . '">Home (All Updates)</a>';
    foreach ($quick as $q) {
        $term = get_category_by_slug($q[1]);
        if ($term && $term->count > 0) {
            $links .= '<a href="' . esc_url(get_category_link($term)) . '">' . esc_html($q[0]) . ' (' . (int) $term->count . ')</a>';
        }
    }
    $age_page = get_page_by_path('age-calculator');
    if ($age_page) {
        $links .= '<a href="' . esc_url(get_permalink($age_page)) . '">Age Calculator</a>';
    }
    echo '<div class="omnihub-empty-cat"><h3>Abhi ' . esc_html($cat) . ' me naya verified update nahi hai</h3><p style="margin:0;">Sirf official PDF se verify kiye gaye notifications hi yahan publish hote hain. Tab tak niche diye active sections dekhein:</p><div class="omnihub-empty-links">' . $links . '</div></div>';
}
add_action('loop_no_results', 'omnihub_render_empty_category_card', 10, 1);
add_action('kadence_archive_no_results', 'omnihub_render_empty_category_card', 10, 1);
add_action('wp_footer', function () {
    if (!is_category()) return;
    global $wp_query;
    if ($wp_query && $wp_query->post_count === 0) {
        ?>
<script>
(function(){
  if (document.querySelector('.omnihub-empty-cat')) return;
  var target = document.querySelector('#archive-container, .content-area .site-main, .content-area');
  if (!target) return;
  var box = document.createElement('div');
  box.innerHTML = <?php ob_start(); omnihub_render_empty_category_card(); echo wp_json_encode(ob_get_clean()); ?>;
  var defErr = target.querySelector('.no-results, .error-404');
  if (defErr) { defErr.replaceWith(box.firstElementChild); } else { target.appendChild(box.firstElementChild); }
})();
</script>
        <?php
    }
}, 50);

/**
 * 6. Sleek 2-column Sarkari Exam Age Calculator shortcode ([omnihub_age_calculator]) with DD/MM/YYYY readout.
 */
add_shortcode('omnihub_age_calculator', function () {
    $today = current_time('Y-m-d');
    ob_start();
    ?>
<style>
.ohd-age-shell{max-width:980px;margin:0 auto;font-family:Inter,'Noto Sans','Noto Sans Devanagari',system-ui,sans-serif}
.ohd-age-hero{background:linear-gradient(135deg,#061A40,#0B2D6B 55%,#1D4ED8);color:#fff;border-radius:18px;padding:26px 24px;margin:0 0 18px;box-shadow:0 12px 30px rgba(6,26,64,.16)}
.ohd-age-hero span{display:inline-block;background:rgba(5,150,105,.9);font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;margin-bottom:8px}
.ohd-age-hero h1{color:#fff!important;font-size:clamp(24px,4vw,32px)!important;margin:0 0 6px!important;font-weight:800}
.ohd-age-hero p{margin:0;color:#DBEAFE;font-size:15px}
.ohd-age-grid{display:grid;grid-template-columns:1.3fr .9fr;gap:18px;align-items:start}
.ohd-age-card,.ohd-age-side{background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:22px;box-shadow:0 4px 18px rgba(15,23,42,.05)}
.ohd-age-side h2{font-size:17px!important;color:#0B2D6B!important;margin:0 0 12px!important}
.ohd-age-table{width:100%;border-collapse:collapse;font-size:14px}
.ohd-age-table th,.ohd-age-table td{padding:9px 10px;border-bottom:1px solid #E2E8F0;text-align:left}
.ohd-age-table th{background:#F8FAFC;color:#0B2D6B;font-weight:700}
.ohd-age-preview{font-size:12.5px;color:#64748B;margin-top:4px;font-weight:500}
@media(max-width:768px){.ohd-age-grid{grid-template-columns:1fr}}
</style>
<div class="ohd-age-shell">
  <div class="ohd-age-hero">
    <span>&#9889; Free Sarkari Exam Tool</span>
    <h1>Age Calculator (Exact Umar Check)</h1>
    <p>SSC, BPSC, BSSC, UPSC, Railway aur Bihar exams ki cut-off date par apni exact umar seconds me check karein.</p>
  </div>
  <div class="ohd-age-grid">
    <div class="ohd-age-card">
      <form id="ohd-age-form" onsubmit="return false;" style="display:grid;gap:14px;">
        <label style="display:block;font-weight:700;color:#0B2D6B;font-size:14.5px;">Date of Birth (Janm Tithi)
          <input type="date" id="ohd-dob" required style="display:block;width:100%;margin-top:6px;padding:12px;border:1.5px solid #CBD5E1;border-radius:10px;font-size:16px;box-sizing:border-box;">
          <div id="ohd-dob-in" class="ohd-age-preview">Format: DD/MM/YYYY</div>
        </label>
        <label style="display:block;font-weight:700;color:#0B2D6B;font-size:14.5px;">Age as on Date (Cut-off Date)
          <input type="date" id="ohd-asof" value="<?php echo esc_attr($today); ?>" required style="display:block;width:100%;margin-top:6px;padding:12px;border:1.5px solid #CBD5E1;border-radius:10px;font-size:16px;box-sizing:border-box;">
          <div id="ohd-asof-in" class="ohd-age-preview"></div>
        </label>
        <div style="display:grid;grid-template-columns:1fr auto;gap:10px;margin-top:4px;">
          <button type="button" id="ohd-age-btn" style="background:#F97316;color:#fff;border:0;border-radius:10px;padding:13px 20px;font-weight:700;font-size:16px;cursor:pointer;min-height:48px;">Calculate Exact Age</button>
          <button type="button" id="ohd-age-reset" style="background:#F1F5F9;color:#0B2D6B;border:1px solid #CBD5E1;border-radius:10px;padding:12px 16px;font-weight:600;font-size:14px;cursor:pointer;min-height:48px;">Reset</button>
        </div>
      </form>
      <div id="ohd-age-out" aria-live="polite" style="display:none;margin-top:18px;padding:18px;border-radius:12px;background:#ECFDF5;border:1px solid #6EE7B7;color:#0F172A;"></div>
    </div>
    <div class="ohd-age-side">
      <h2>Typical Age Relaxation Guide</h2>
      <table class="ohd-age-table">
        <thead><tr><th>Category</th><th>Usual Relaxation*</th></tr></thead>
        <tbody>
          <tr><td>General / UR</td><td>As per post limit</td></tr>
          <tr><td>OBC / EBC / BC</td><td>+3 Years</td></tr>
          <tr><td>SC / ST</td><td>+5 Years</td></tr>
          <tr><td>PwD (Divyang)</td><td>+10 Years (up to 15)</td></tr>
          <tr><td>Ex-Servicemen</td><td>As per Govt rules</td></tr>
        </tbody>
      </table>
      <p style="margin:12px 0 0;font-size:12.5px;color:#64748B;">*Ye sirf general reference hai. Final eligibility aur exact cut-off date ke liye hamesha <strong>official notification PDF</strong> dekhein.</p>
    </div>
  </div>
</div>
<script>
(function(){
  var dobEl = document.getElementById('ohd-dob');
  var asEl  = document.getElementById('ohd-asof');
  var dobIn = document.getElementById('ohd-dob-in');
  var asIn  = document.getElementById('ohd-asof-in');
  var btn   = document.getElementById('ohd-age-btn');
  var rst   = document.getElementById('ohd-age-reset');
  var out   = document.getElementById('ohd-age-out');
  if (!btn || !dobEl || !asEl || !out) return;
  function fmtIn(v) {
    if (!v) return 'Format: DD/MM/YYYY';
    var p = v.split('-');
    return p.length === 3 ? 'Indian format: ' + p[2] + '/' + p[1] + '/' + p[0] : '';
  }
  asIn.textContent = fmtIn(asEl.value);
  dobEl.addEventListener('change', function(){ dobIn.textContent = fmtIn(dobEl.value); });
  asEl.addEventListener('change', function(){ asIn.textContent = fmtIn(asEl.value); });
  function calc() {
    if (!dobEl.value || !asEl.value) {
      out.style.display = 'block'; out.style.background = '#FFFBEB'; out.style.borderColor = '#FCD34D';
      out.innerHTML = '<strong>Kripya Date of Birth aur Cut-off Date dono chunein.</strong>'; return;
    }
    var p1 = dobEl.value.split('-').map(Number), p2 = asEl.value.split('-').map(Number);
    var d1 = new Date(Date.UTC(p1[0], p1[1] - 1, p1[2])), d2 = new Date(Date.UTC(p2[0], p2[1] - 1, p2[2]));
    if (d2 < d1) {
      out.style.display = 'block'; out.style.background = '#FEF2F2'; out.style.borderColor = '#FCA5A5';
      out.innerHTML = '<strong>Cut-off date, Date of Birth se pehle nahi ho sakti.</strong>'; return;
    }
    var y = p2[0] - p1[0], m = p2[1] - p1[1], d = p2[2] - p1[2];
    if (d < 0) { m -= 1; d += new Date(Date.UTC(p2[0], p2[1] - 1, 0)).getUTCDate(); }
    if (m < 0) { y -= 1; m += 12; }
    var totalDays = Math.floor((d2 - d1) / 86400000), totalMonths = y * 12 + m;
    out.style.display = 'block'; out.style.background = '#ECFDF5'; out.style.borderColor = '#6EE7B7';
    out.innerHTML = '<div style="font-size:12px;color:#059669;font-weight:700;text-transform:uppercase;letter-spacing:.4px;">Aapki Exact Age (' + fmtIn(asEl.value).replace('Indian format: ', '') + ' ko)</div>'
      + '<div style="font-size:26px;font-weight:800;color:#0B2D6B;margin:4px 0 8px;">' + y + ' Years, ' + m + ' Months, ' + d + ' Days</div>'
      + '<div style="font-size:13.5px;color:#475569;">Total Months: <strong>' + totalMonths.toLocaleString('en-IN') + '</strong> &middot; Total Days: <strong>' + totalDays.toLocaleString('en-IN') + '</strong></div>';
  }
  btn.addEventListener('click', calc);
  rst.addEventListener('click', function(){
    dobEl.value = ''; dobIn.textContent = 'Format: DD/MM/YYYY';
    asEl.value = '<?php echo esc_js($today); ?>'; asIn.textContent = fmtIn(asEl.value);
    out.style.display = 'none';
  });
})();
</script>
    <?php
    return ob_get_clean();
});

/**
 * 7. Render clean Rank Math breadcrumbs at the top of single posts when enabled.
 */
add_filter('the_content', function ($content) {
    if (!is_singular('post') || !function_exists('rank_math_get_breadcrumbs') || !is_main_query() || !in_the_loop()) {
        return $content;
    }
    $bc = rank_math_get_breadcrumbs();
    if (!$bc) {
        return $content;
    }
    return '<div class="ohd-breadcrumbs" style="font-size:13px;color:#64748B;margin:0 0 14px;">' . $bc . '</div>' . $content;
}, 5);

/**
 * 8. Emit Google-for-Jobs JobPosting JSON-LD on ACTIVE future job/walk-in single posts only.
 *    Automatically stops emitting the moment the last/interview date passes (100% policy-safe).
 */
add_action('wp_head', function () {
    if (is_front_page() || (is_page() && !has_post_thumbnail())) {
        $icon = get_site_icon_url(512);
        if ($icon) {
            echo '<meta property="og:image" content="' . esc_url($icon) . '" />' . "\n";
            echo '<meta property="og:image:width" content="512" />' . "\n";
            echo '<meta property="og:image:height" content="512" />' . "\n";
            echo '<meta name="twitter:image" content="' . esc_url($icon) . '" />' . "\n";
        }
        return;
    }
    if (!is_singular('post') || !function_exists('ohd_info')) {
        return;
    }
    $pid = get_queried_object_id();
    $post = get_post($pid);
    if (!$post || $post->post_status !== 'publish') {
        return;
    }
    // Skip if post body already carries a JobPosting script tag.
    if (stripos($post->post_content, '"JobPosting"') !== false) {
        return;
    }
    $i = ohd_info($pid);
    if (!in_array($i['type'], array('job', 'walkin'), true) || !$i['active'] || empty($i['key'])) {
        return;
    }
    $org = trim($i['org'] ?: $i['short']);
    if (!$org || strcasecmp($org, 'Notice') === 0) {
        return;
    }
    $desc = trim(wp_strip_all_tags($post->post_excerpt ?: wp_trim_words($post->post_content, 60, '...')));
    $is_bihar = stripos($post->post_title . ' ' . $org, 'Bihar') !== false || stripos($post->post_title . ' ' . $org, 'Patna') !== false;
    $schema = array(
        '@context' => 'https://schema.org',
        '@type' => 'JobPosting',
        'title' => get_the_title($pid),
        'description' => $desc,
        'datePosted' => get_the_date('Y-m-d', $pid),
        'validThrough' => $i['key'] . 'T23:59:59+05:30',
        'employmentType' => $i['type'] === 'walkin' ? 'FULL_TIME' : 'FULL_TIME',
        'hiringOrganization' => array(
            '@type' => 'Organization',
            'name' => $org,
            'sameAs' => $i['site'] ?: home_url('/'),
        ),
        'jobLocation' => array(
            '@type' => 'Place',
            'address' => array(
                '@type' => 'PostalAddress',
                'addressRegion' => $is_bihar ? 'Bihar' : 'India',
                'addressCountry' => 'IN',
            ),
        ),
        'identifier' => array(
            '@type' => 'PropertyValue',
            'name' => $org,
            'value' => $i['advt'] ?: ('omnihub-' . $pid),
        ),
        'directApply' => false,
    );
    echo '<script type="application/ld+json" id="ohd-jobposting">' . wp_json_encode($schema, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . '</script>' . "\n";
}, 40);

/**
 * 9. Add clean body class on OmniHub student tool pages so Kadence outer wrappers clear automatically.
 */
add_filter('body_class', function ($classes) {
    if (is_page(array('photo-resizer', 'saved-jobs', 'age-calculator'))) {
        $classes[] = 'ohd-tool-page';
    }
    return $classes;
});

/**
 * 10. Zero-upload, 100% browser-side Photo & Signature Resizer / KB Compressor ([omnihub_photo_resizer]).
 *     Directly beats ad-heavy competitor resizers — files NEVER leave the student's phone/PC.
 */
add_shortcode('omnihub_photo_resizer', function () {
    ob_start();
    ?>
<style>
.ohd-tool-shell{max-width:1020px;margin:0 auto;font-family:Inter,'Noto Sans','Noto Sans Devanagari',system-ui,sans-serif;color:#0F172A}
.ohd-tool-hero{background:linear-gradient(135deg,#071936,#0C2B5E 58%,#1D4ED8);color:#fff;border-radius:18px;padding:26px 24px;margin:0 0 18px;box-shadow:0 12px 30px rgba(7,25,54,.16)}
.ohd-tool-hero span{display:inline-block;background:rgba(5,150,105,.92);font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;margin-bottom:8px}
.ohd-tool-hero h1{color:#fff!important;font-size:clamp(22px,4vw,30px)!important;margin:0 0 6px!important;font-weight:800}
.ohd-tool-hero p{margin:0;color:#DBEAFE;font-size:14.5px;line-height:1.5}
.ohd-pr-grid{display:grid;grid-template-columns:1.15fr .85fr;gap:18px;align-items:start}
.ohd-pr-card{background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:20px;box-shadow:0 4px 18px rgba(15,23,42,.05)}
.ohd-pr-presets{display:flex;flex-wrap:wrap;gap:7px;margin:0 0 14px}
.ohd-pr-presets button{background:#F1F5F9;border:1.5px solid #CBD5E1;color:#071936;font-size:12px;font-weight:700;padding:7px 11px;border-radius:9px;cursor:pointer}
.ohd-pr-presets button.on{background:#071936;border-color:#071936;color:#fff}
.ohd-pr-drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;border:2px dashed #93C5FD;background:#EFF6FF;border-radius:12px;padding:22px 14px;text-align:center;cursor:pointer;margin-bottom:14px}
.ohd-pr-drop b{color:#1E3A8A;font-size:14.5px}.ohd-pr-drop small{color:#475569;font-size:12.5px}
.ohd-pr-fields{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:12px}
.ohd-pr-fields label,.ohd-pr-stamp label{display:block;font-size:12px;font-weight:700;color:#071936}
.ohd-pr-fields input,.ohd-pr-stamp input[type="text"],.ohd-pr-stamp input[type="date"]{width:100%;margin-top:4px;padding:9px 10px;border:1.5px solid #CBD5E1;border-radius:8px;font-size:14px;box-sizing:border-box}
.ohd-pr-stamp{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:12px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;margin-bottom:14px}
.ohd-pr-btn{width:100%;background:#FF5A1F;color:#fff;border:0;border-radius:10px;padding:13px 18px;font-weight:800;font-size:15.5px;cursor:pointer;min-height:48px}
.ohd-pr-btn:disabled{opacity:.5;cursor:not-allowed}
.ohd-pr-prev{display:flex;align-items:center;justify-content:center;min-height:210px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:10px;margin-bottom:12px;overflow:hidden}
.ohd-pr-prev img{max-width:100%;max-height:280px;border-radius:6px;box-shadow:0 4px 12px rgba(7,25,54,.12)}
.ohd-pr-meta{font-size:13px;color:#334155;background:#ECFDF5;border:1px solid #A7F3D0;border-radius:10px;padding:10px 12px;margin-bottom:12px;line-height:1.5}
.ohd-pr-meta.warn{background:#FFFBEB;border-color:#FCD34D;color:#92400E}
.ohd-pr-dl{display:inline-flex;align-items:center;justify-content:center;width:100%;min-height:46px;border-radius:10px;background:#059669;color:#fff!important;font-weight:800;text-decoration:none!important;font-size:15px}
.ohd-pr-note{font-size:12.5px;color:#64748B;margin:12px 0 0;line-height:1.5}
@media(max-width:768px){.ohd-pr-grid{grid-template-columns:1fr}.ohd-pr-fields{grid-template-columns:repeat(2,1fr)}.ohd-pr-stamp{grid-template-columns:1fr}}
</style>
<div class="ohd-tool-shell">
  <div class="ohd-tool-hero">
    <span>&#128274; 100% Private &middot; Zero Server Upload</span>
    <h1>Photo &amp; Signature Resizer (KB Compressor)</h1>
    <p>SSC, BPSC, BSSC, Railway RRB aur UPSC forms ke liye exact size (KB &amp; Pixels) JPG turant banayein — aapki photo phone/PC se bahar nahi jaati.</p>
  </div>
  <div class="ohd-pr-grid">
    <div class="ohd-pr-card">
      <div class="ohd-pr-presets" id="ohd-pr-presets">
        <button type="button" class="on" data-w="350" data-h="450" data-min="20" data-max="50" data-name="ssc-photo">SSC Photo (20–50 KB)</button>
        <button type="button" data-w="300" data-h="120" data-min="10" data-max="20" data-name="ssc-signature">SSC Sig (10–20 KB)</button>
        <button type="button" data-w="350" data-h="450" data-min="20" data-max="50" data-name="bpsc-photo">BPSC / BSSC Photo</button>
        <button type="button" data-w="320" data-h="420" data-min="30" data-max="70" data-name="rrb-photo">Railway RRB (30–70 KB)</button>
        <button type="button" data-w="550" data-h="550" data-min="20" data-max="300" data-name="upsc-photo">UPSC Photo (20–300 KB)</button>
      </div>
      <label class="ohd-pr-drop" for="ohd-pr-file">
        <b>&#128247; Photo ya Signature chunein (JPG / PNG / WebP)</b>
        <small id="ohd-pr-picked">Tap karein — phone gallery ya computer se select karein</small>
        <input type="file" id="ohd-pr-file" accept="image/*" style="display:none">
      </label>
      <div class="ohd-pr-fields">
        <label>Width (px)<input type="number" id="ohd-pr-w" value="350" min="60" max="2000"></label>
        <label>Height (px)<input type="number" id="ohd-pr-h" value="450" min="40" max="2000"></label>
        <label>Max Size (KB)<input type="number" id="ohd-pr-max" value="50" min="5" max="1000"></label>
      </div>
      <div class="ohd-pr-stamp">
        <label>Photo par Naam (Optional)<input type="text" id="ohd-pr-name" placeholder="Jaise: RAHUL KUMAR"></label>
        <label>Photo Date (Optional)<input type="date" id="ohd-pr-date"></label>
      </div>
      <button type="button" class="ohd-pr-btn" id="ohd-pr-go" disabled>Resize &amp; Compress JPG</button>
      <p class="ohd-pr-note"><strong>Note:</strong> Hamesha official notification PDF mein di gayi exact pixel/KB limit verify karein. Aspect ratio bina cut/stretch kiye saaf white background par fit hota hai.</p>
    </div>
    <div class="ohd-pr-card">
      <div class="ohd-pr-prev" id="ohd-pr-prev"><span style="color:#64748B;font-size:13.5px;text-align:center;">Yahan aapki resized JPG photo ka preview dikhega</span></div>
      <div class="ohd-pr-meta" id="ohd-pr-meta" style="display:none"></div>
      <a class="ohd-pr-dl" id="ohd-pr-dl" style="display:none" download="omnihub-resized.jpg">Download Ready JPG &#8595;</a>
      <p class="ohd-pr-note">Bina ads, bina login, bina watermark. <a href="<?php echo esc_url(home_url('/age-calculator/')); ?>">Age Calculator</a> aur <a href="<?php echo esc_url(home_url('/saved-jobs/')); ?>">Saved Jobs Tracker</a> bhi free use karein.</p>
    </div>
  </div>
</div>
<script>
(function(){
  var fileEl=document.getElementById('ohd-pr-file'), picked=document.getElementById('ohd-pr-picked'),
      wEl=document.getElementById('ohd-pr-w'), hEl=document.getElementById('ohd-pr-h'), maxEl=document.getElementById('ohd-pr-max'),
      nameEl=document.getElementById('ohd-pr-name'), dateEl=document.getElementById('ohd-pr-date'),
      go=document.getElementById('ohd-pr-go'), prev=document.getElementById('ohd-pr-prev'),
      meta=document.getElementById('ohd-pr-meta'), dl=document.getElementById('ohd-pr-dl');
  if(!fileEl||!go) return;
  var img=null, origKB=0, slug='ssc-photo', lastUrl='';
  document.querySelectorAll('#ohd-pr-presets button').forEach(function(b){
    b.addEventListener('click',function(){
      document.querySelectorAll('#ohd-pr-presets button').forEach(function(x){x.classList.remove('on');});
      b.classList.add('on');
      wEl.value=b.dataset.w; hEl.value=b.dataset.h; maxEl.value=b.dataset.max; slug=b.dataset.name;
      if(img) render();
    });
  });
  fileEl.addEventListener('change',function(){
    var f=fileEl.files && fileEl.files[0]; if(!f) return;
    origKB=(f.size/1024); picked.textContent=f.name+' ('+origKB.toFixed(1)+' KB)';
    var r=new FileReader();
    r.onload=function(e){
      var im=new Image();
      im.onload=function(){ img=im; go.disabled=false; render(); };
      im.src=e.target.result;
    };
    r.readAsDataURL(f);
  });
  function fmtDate(v){ if(!v) return ''; var p=v.split('-'); return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:v; }
  function render(){
    if(!img) return;
    var W=Math.max(60,Math.min(2000,parseInt(wEl.value,10)||350));
    var H=Math.max(40,Math.min(2000,parseInt(hEl.value,10)||450));
    var maxKB=Math.max(5,Math.min(1000,parseInt(maxEl.value,10)||50));
    var stampName=(nameEl.value||'').trim().toUpperCase();
    var stampDate=fmtDate(dateEl.value);
    var stripH=(stampName||stampDate)?Math.max(38,Math.round(H*0.14)):0;
    var cv=document.createElement('canvas'); cv.width=W; cv.height=H;
    var ctx=cv.getContext('2d');
    ctx.fillStyle='#FFFFFF'; ctx.fillRect(0,0,W,H);
    var availH=H-stripH;
    var scale=Math.min(W/img.naturalWidth,availH/img.naturalHeight);
    var dw=img.naturalWidth*scale, dh=img.naturalHeight*scale;
    ctx.drawImage(img,(W-dw)/2,(availH-dh)/2,dw,dh);
    if(stripH){
      ctx.fillStyle='#FFFFFF'; ctx.fillRect(0,H-stripH,W,stripH);
      ctx.strokeStyle='#CBD5E1'; ctx.beginPath(); ctx.moveTo(0,H-stripH); ctx.lineTo(W,H-stripH); ctx.stroke();
      ctx.fillStyle='#0F172A'; ctx.textAlign='center';
      var f1=Math.max(11,Math.round(stripH*0.30));
      if(stampName&&stampDate){
        ctx.font='700 '+f1+'px Arial,sans-serif'; ctx.fillText(stampName,W/2,H-stripH*0.52);
        ctx.font='600 '+Math.max(10,Math.round(f1*0.86))+'px Arial,sans-serif'; ctx.fillText('DOP: '+stampDate,W/2,H-stripH*0.16);
      } else {
        ctx.font='700 '+Math.max(12,Math.round(stripH*0.38))+'px Arial,sans-serif';
        ctx.fillText(stampName||('DOP: '+stampDate),W/2,H-stripH*0.34);
      }
    }
    var targetBytes=maxKB*1024;
    var lo=0.25, hi=0.95, best=null;
    for(var i=0;i<9;i++){
      var q=(lo+hi)/2;
      var data=cv.toDataURL('image/jpeg',q);
      var bytes=Math.round((data.length-23)*0.75);
      if(bytes<=targetBytes){ best={data:data,bytes:bytes,q:q}; lo=q; } else { hi=q; }
    }
    if(!best){ var data=cv.toDataURL('image/jpeg',0.22); best={data:data,bytes:Math.round((data.length-23)*0.75),q:0.22}; }
    var outKB=best.bytes/1024;
    prev.innerHTML='<img alt="Resized preview" src="'+best.data+'">';
    meta.style.display='block';
    var ok=outKB<=maxKB;
    meta.className='ohd-pr-meta'+(ok?'':' warn');
    meta.innerHTML=(ok?'<strong>&#10003; Ready to Upload!</strong>':'<strong>&#9888; Slightly over target:</strong>')
      +' Output: <b>'+outKB.toFixed(1)+' KB</b> (Original: '+origKB.toFixed(1)+' KB) &middot; <b>'+W+'&times;'+H+' px</b> &middot; Quality '+Math.round(best.q*100)+'%';
    dl.href=best.data;
    dl.download=slug+'-'+W+'x'+H+'-'+Math.round(outKB)+'kb.jpg';
    dl.style.display='inline-flex';
  }
  go.addEventListener('click',render);
  nameEl.addEventListener('input',function(){ if(img) render(); });
  dateEl.addEventListener('change',function(){ if(img) render(); });
})();
</script>
    <?php
    return ob_get_clean();
});

/**
 * 11. Zero-login Saved Jobs & Deadline Tracker ([omnihub_saved_jobs]).
 *     Reads bookmarks saved in localStorage ('ohd_saved_jobs_v1') from any post's Save button.
 */
add_shortcode('omnihub_saved_jobs', function () {
    ob_start();
    ?>
<style>
.ohd-sv-list{display:grid;gap:12px;margin-top:16px}
.ohd-sv-item{background:#fff;border:1px solid #E2E8F0;border-left:4px solid #059669;border-radius:14px;padding:16px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;box-shadow:0 4px 14px rgba(7,25,54,.04)}
.ohd-sv-item.off{border-left-color:#D97706}
.ohd-sv-info{flex:1;min-width:220px}
.ohd-sv-info a{font-weight:800;font-size:15.5px;color:#071936;text-decoration:none;line-height:1.35}
.ohd-sv-info a:hover{color:#1D4ED8}
.ohd-sv-meta{font-size:12.5px;color:#475569;margin-top:5px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.ohd-sv-pill{background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE;font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px}
.ohd-sv-acts{display:flex;flex-wrap:wrap;gap:8px}
.ohd-sv-acts a,.ohd-sv-acts button{padding:8px 13px;border-radius:8px;font-size:13px;font-weight:700;text-decoration:none!important;cursor:pointer;border:1px solid #CBD5E1;background:#fff;color:#071936}
.ohd-sv-acts .open{background:#059669;border-color:#059669;color:#fff!important}
.ohd-sv-acts .del{color:#DC2626;border-color:#FCA5A5;background:#FEF2F2}
.ohd-sv-empty{background:#fff;border:1px dashed #CBD5E1;border-radius:14px;padding:28px 20px;text-align:center;color:#475569}
</style>
<div class="ohd-tool-shell">
  <div class="ohd-tool-hero">
    <span>&#128278; Zero Login &middot; Saved on Your Device</span>
    <h1>Saved Jobs &amp; Deadline Tracker</h1>
    <p>Kisi bhi job, walk-in, result ya answer key post par <strong>Save</strong> button dabayein — yahan saare deadlines ek saaf list mein milenge.</p>
  </div>
  <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
    <strong id="ohd-sv-count" style="color:#071936;font-size:15px;">0 Saved Items</strong>
    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <a href="<?php echo esc_url(home_url('/')); ?>" style="padding:8px 14px;border-radius:8px;background:#071936;color:#fff!important;text-decoration:none!important;font-weight:700;font-size:13px;">+ Explore Jobs</a>
      <button type="button" id="ohd-sv-clear" style="padding:8px 14px;border-radius:8px;background:#fff;color:#DC2626;border:1px solid #FCA5A5;font-weight:700;font-size:13px;cursor:pointer;">Clear All</button>
    </div>
  </div>
  <div id="ohd-sv-root" class="ohd-sv-list"></div>
</div>
<script>
(function(){
  var KEY='ohd_saved_jobs_v1', root=document.getElementById('ohd-sv-root'), cnt=document.getElementById('ohd-sv-count'), clr=document.getElementById('ohd-sv-clear');
  if(!root) return;
  function load(){ try{ return JSON.parse(localStorage.getItem(KEY)||'[]')||[]; }catch(e){ return []; } }
  function save(arr){ try{ localStorage.setItem(KEY,JSON.stringify(arr)); }catch(e){} }
  function esc(s){ return String(s||'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
  function draw(){
    var items=load();
    cnt.textContent=items.length+' Saved Item'+(items.length===1?'':'s');
    clr.style.display=items.length?'inline-block':'none';
    if(!items.length){
      root.innerHTML='<div class="ohd-sv-empty"><b>Abhi koi job save nahi hai</b><p style="margin:6px 0 12px;">Kisi bhi recruitment, walk-in, result ya answer key post par <strong>&#9734; Save Job</strong> click karein taaki baad mein yahan turant mil jaaye.</p><a href="<?php echo esc_url(home_url('/')); ?>" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#FF5A1F;color:#fff!important;font-weight:800;text-decoration:none!important;">Latest Jobs Dekhein &rarr;</a></div>';
      return;
    }
    root.innerHTML=items.map(function(it){
      var isOff=/offline|walk/i.test(it.mode||'');
      return '<div class="ohd-sv-item'+(isOff?' off':'')+'">'
        +'<div class="ohd-sv-info"><a href="'+esc(it.url)+'">'+esc(it.title)+'</a>'
        +'<div class="ohd-sv-meta">'
        +(it.status?'<span class="ohd-sv-pill">'+esc(it.status)+'</span>':'')
        +(it.mode?'<span>'+esc(it.mode)+'</span>':'')
        +(it.deadline?'<span><b>Date:</b> '+esc(it.deadline)+'</span>':'')
        +'</div></div>'
        +'<div class="ohd-sv-acts">'
        +'<a class="open" href="'+esc(it.url)+'">Open Post</a>'
        +(it.pdf?'<a href="'+esc(it.pdf)+'" target="_blank" rel="noopener noreferrer">PDF &#8599;</a>':'')
        +'<button type="button" class="del" data-id="'+esc(it.id)+'">Remove</button>'
        +'</div></div>';
    }).join('');
    root.querySelectorAll('.del').forEach(function(b){
      b.addEventListener('click',function(){
        var id=b.getAttribute('data-id');
        save(load().filter(function(x){ return String(x.id)!==String(id); }));
        draw();
      });
    });
  }
  clr.addEventListener('click',function(){ if(confirm('Saari saved jobs hata dein?')){ save([]); draw(); } });
  draw();
})();
</script>
    <?php
    return ob_get_clean();
});

/**
 * 12. Interactive Offline / Walk-In Document Checklist persisted per post in localStorage.
 */
add_action('wp_footer', function () {
    if (!is_singular('post')) return;
    $pid = (int) get_queried_object_id();
    ?>
<script>
(function(){
  var ul = document.querySelector('.omnihub-doc-checklist');
  if (!ul) return;
  var key = 'ohd_docs_<?php echo $pid; ?>';
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch(e) {}
  var items = Array.prototype.slice.call(ul.querySelectorAll('li'));
  if (!items.length) return;
  var badge = document.createElement('div');
  badge.className = 'ohd-doc-prog';
  ul.parentNode.insertBefore(badge, ul);
  function updateBadge(){
    var done = 0;
    items.forEach(function(li, idx){
      var ok = !!saved[idx];
      li.classList.toggle('is-checked', ok);
      if (ok) done++;
    });
    badge.classList.toggle('done', done === items.length);
    badge.textContent = (done === items.length ? '✓ Sab documents ready: ' : '☐ Checklist progress: ') + done + ' / ' + items.length + ' ready (saved automatically)';
  }
  items.forEach(function(li, idx){
    var lbl = document.createElement('label');
    var cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !!saved[idx];
    cb.addEventListener('change', function(){
      saved[idx] = cb.checked ? 1 : 0;
      try { localStorage.setItem(key, JSON.stringify(saved)); } catch(e) {}
      updateBadge();
    });
    var span = document.createElement('span');
    span.innerHTML = li.innerHTML;
    li.innerHTML = '';
    lbl.appendChild(cb);
    lbl.appendChild(span);
    li.appendChild(lbl);
  });
  updateBadge();
})();
</script>
    <?php
}, 95);

/**
 * 13. Auto-emit FAQPage JSON-LD on single posts containing OmniHub Q/A pairs (zero duplicate if already present).
 *     Directly targets voice/long-tail searches like "<vacancy> last date", "age limit", "qualification", "DD fee".
 */
add_action('wp_head', function () {
    if (!is_singular('post')) {
        return;
    }
    $pid = get_queried_object_id();
    $post = get_post($pid);
    if (!$post || $post->post_status !== 'publish') {
        return;
    }
    $content = (string) $post->post_content;
    if (stripos($content, '"FAQPage"') !== false) {
        return;
    }
    $entities = array();
    if (preg_match_all('#<p[^>]*>\s*<strong>\s*(Q\.[^<]{4,240})\s*</strong>\s*<br\s*/?>\s*Ans\.\s*(.*?)\s*</p>#is', $content, $matches, PREG_SET_ORDER)) {
        foreach ($matches as $m) {
            $q = trim(html_entity_decode(wp_strip_all_tags($m[1]), ENT_QUOTES, 'UTF-8'));
            $a = trim(html_entity_decode(wp_strip_all_tags($m[2]), ENT_QUOTES, 'UTF-8'));
            if ($q && $a && strlen($a) >= 5) {
                $entities[] = array(
                    '@type' => 'Question',
                    'name' => $q,
                    'acceptedAnswer' => array(
                        '@type' => 'Answer',
                        'text' => $a,
                    ),
                );
            }
        }
    }
    if (count($entities) < 2) {
        return;
    }
    $ld = array(
        '@context' => 'https://schema.org',
        '@type' => 'FAQPage',
        'mainEntity' => array_slice($entities, 0, 8),
    );
    echo '<script type="application/ld+json" id="ohd-post-faqpage">' . wp_json_encode($ld, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . '</script>' . "\n";
}, 41);

/**
 * 14. Auto Search-Intent meta description fallback for posts published without custom Rank Math description.
 */
add_filter('rank_math/frontend/description', function ($desc) {
    if (!empty($desc) || !is_singular('post') || !function_exists('ohd_info')) {
        return $desc;
    }
    $pid = get_queried_object_id();
    $i = ohd_info($pid);
    $title = get_the_title($pid);
    $parts = array($title);
    if (!empty($i['vac'])) {
        $parts[] = 'Posts: ' . $i['vac'];
    }
    if (!empty($i['key'])) {
        $parts[] = ucfirst($i['keylbl'] ?: 'Date') . ': ' . ohd_fmt($i['key']);
    }
    if (!empty($i['mode_label'])) {
        $parts[] = $i['mode_label'];
    }
    $parts[] = 'Official notification PDF, eligibility, fee aur direct link OmniHub Daily par.';
    return mb_strimwidth(implode(' | ', $parts), 0, 158, '...');
}, 20);

/**
 * 15. Free, zero-config IndexNow key verification endpoint + instant auto-ping on publish/update.
 *     Notifies Bing, DuckDuckGo, Yandex, Seznam & AI search engines within seconds (no API key or cost).
 */
function omnihub_get_indexnow_key() {
    $key = get_option('ohd_indexnow_key', '');
    if (!is_string($key) || !preg_match('/^[a-f0-9]{32}$/', $key)) {
        $key = md5(wp_salt('auth') . '|' . home_url('/'));
        update_option('ohd_indexnow_key', $key, false);
    }
    return $key;
}

function omnihub_ping_indexnow_urls($urls) {
    $host = parse_url(home_url('/'), PHP_URL_HOST);
    if (!$host || empty($urls)) {
        return array('ok' => false, 'reason' => 'empty_host_or_urls');
    }
    $clean = array();
    foreach ((array) $urls as $u) {
        if (is_string($u) && strpos($u, home_url('/')) === 0) {
            $clean[] = $u;
        }
    }
    $clean = array_values(array_unique(array_slice($clean, 0, 100)));
    if (empty($clean)) {
        return array('ok' => false, 'reason' => 'no_valid_urls');
    }
    $key = omnihub_get_indexnow_key();
    $body = wp_json_encode(array(
        'host' => $host,
        'key' => $key,
        'keyLocation' => home_url('/' . $key . '.txt'),
        'urlList' => $clean,
    ), JSON_UNESCAPED_SLASHES);

    $res = wp_remote_post('https://api.indexnow.org/indexnow', array(
        'timeout' => 5,
        'blocking' => true,
        'headers' => array('Content-Type' => 'application/json; charset=utf-8'),
        'body' => $body,
    ));
    if (is_wp_error($res)) {
        return array('ok' => false, 'error' => $res->get_error_message());
    }
    $code = (int) wp_remote_retrieve_response_code($res);
    return array('ok' => ($code >= 200 && $code < 300), 'status' => $code, 'count' => count($clean));
}

add_action('template_redirect', function () {
    $uri = isset($_SERVER['REQUEST_URI']) ? parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) : '';
    if (!is_string($uri) || !preg_match('#^/([a-f0-9]{32})\.txt$#', $uri, $m)) {
        return;
    }
    $key = omnihub_get_indexnow_key();
    if (hash_equals($key, $m[1])) {
        status_header(200);
        header('Content-Type: text/plain; charset=utf-8');
        header('X-Robots-Tag: noindex');
        echo $key;
        exit;
    }
}, 1);

add_action('transition_post_status', function ($new_status, $old_status, $post) {
    if (!$post || $post->post_type !== 'post' || $new_status !== 'publish') {
        return;
    }
    if (wp_is_post_revision($post->ID) || wp_is_post_autosave($post->ID)) {
        return;
    }
    // Debounce repeated saves of the same post within 10 minutes.
    $tkey = 'ohd_inow_' . (int) $post->ID;
    if (get_transient($tkey)) {
        return;
    }
    set_transient($tkey, 1, 600);
    $url = get_permalink($post->ID);
    if (!$url) {
        return;
    }
    $host = parse_url(home_url('/'), PHP_URL_HOST);
    $key = omnihub_get_indexnow_key();
    wp_remote_post('https://api.indexnow.org/indexnow', array(
        'timeout' => 3,
        'blocking' => false,
        'headers' => array('Content-Type' => 'application/json; charset=utf-8'),
        'body' => wp_json_encode(array(
            'host' => $host,
            'key' => $key,
            'keyLocation' => home_url('/' . $key . '.txt'),
            'urlList' => array($url, home_url('/')),
        ), JSON_UNESCAPED_SLASHES),
    ));
}, 20, 3);

