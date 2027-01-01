<?php
/**
 * Plugin Name: OmniHub Brand & UX Polish
 * Description: Companion mu-plugin for OmniHub Daily: unified brand tokens, responsive styling for
 *              job cards & archives, header logo sizing guard, self-excluding Related Updates
 *              shortcode, interactive Age Calculator shortcode, Rank Math breadcrumbs,
 *              favicon.ico 301 redirect (when Site Icon is set), and helpful empty-category
 *              guidance (including Kadence theme hook).
 * Version:     1.2.0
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
 * 2. Unified, brand-grade, mobile-first styling (aligned with Code Snippets #7-#11).
 */
add_action('wp_head', function () {
    if (!is_singular('post') && !is_archive() && !is_home() && !is_search()) {
        return;
    }
    ?>
<style id="omnihub-brand-ux">
:root {
    --oh-navy: #0B3D91;
    --oh-navy-dark: #072A66;
    --oh-orange: #FF7A00;
    --oh-green: #12A150;
    --oh-red: #C94141;
    --oh-amber: #9A6700;
    --oh-bg: #F5F8FC;
    --oh-text: #0F172A;
    --oh-muted: #5B6B7C;
    --oh-line: #E2E8F0;
}
.custom-logo-link img,
.site-branding img.custom-logo,
.site-logo img {
    max-height: 44px !important;
    width: auto !important;
    height: auto !important;
    object-fit: contain;
    vertical-align: middle;
}
.omnihub-govjob-notification {
    font-family: Inter, "Noto Sans", "Noto Sans Devanagari", system-ui, -apple-system, sans-serif;
    line-height: 1.65;
    color: var(--oh-text);
}
.omnihub-govjob-notification .omnihub-applications-closed {
    border: 1px solid #d29922;
    border-left: 4px solid var(--oh-amber);
    background: #fff8c5;
    padding: 10px 14px;
    border-radius: 8px;
    color: #5c3d00;
}
.omnihub-govjob-notification .omnihub-pdf-archived {
    color: #ffffff;
}
.omnihub-accordion {
    background: #fafbfc;
    border: 1px solid var(--oh-line);
    border-radius: 10px;
}
.omnihub-accordion[open] {
    background: #ffffff;
}
.omnihub-accordion summary {
    color: var(--oh-navy);
    list-style-position: inside;
    min-height: 28px;
}
.omnihub-related-updates {
    margin: 24px 0 0;
    padding: 14px 16px;
    border: 1px solid var(--oh-line);
    border-radius: 12px;
    background: #ffffff;
}
.omnihub-related-updates h3 {
    margin: 0 0 10px;
    font-size: 1.05rem;
    color: var(--oh-navy);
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
    color: var(--oh-muted);
    margin-left: 6px;
}
.omnihub-empty-cat {
    background: #ffffff;
    border: 1px solid var(--oh-line);
    border-left: 4px solid var(--oh-navy);
    border-radius: 12px;
    padding: 18px;
    margin: 18px 0;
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
    background: #EEF4FF;
    color: var(--oh-navy);
    font-weight: 600;
    font-size: 0.9rem;
    text-decoration: none;
    border: 1px solid #C7D9F8;
}
.omnihub-empty-links a:hover {
    background: var(--oh-navy);
    color: #ffffff;
}
.archive .entry.loop-entry,
.search .entry.loop-entry {
    border-radius: 12px;
    border: 1px solid var(--oh-line);
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.05);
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
 * 4. Helpful empty-category fallback for standard WP & Kadence themes instead of raw "Nothing Found".
 */
function omnihub_render_empty_category_card() {
    static $rendered = false;
    if ($rendered || !is_category()) {
        return;
    }
    $rendered = true;
    $cat = single_cat_title('', false);
    $quick = array(
        array('Latest Verified Results', 'result'),
        array('Answer Keys', 'answer-key'),
        array('Bihar Jobs', 'bihar-jobs'),
    );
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
    echo '<div class="omnihub-empty-cat">';
    echo '<h3>Abhi ' . esc_html($cat) . ' me naya verified update nahi hai</h3>';
    echo '<p style="margin:0;">Sirf official PDF se verify kiye gaye notifications hi yahan publish hote hain. Tab tak niche diye active sections dekhein:</p>';
    echo '<div class="omnihub-empty-links">' . $links . '</div>';
    echo '</div>';
}

add_action('loop_no_results', 'omnihub_render_empty_category_card');
add_action('kadence_archive_no_results', 'omnihub_render_empty_category_card');
add_action('wp_footer', function () {
    if (!is_category()) {
        return;
    }
    global $wp_query;
    if ($wp_query && $wp_query->post_count === 0) {
        ?>
<script>
(function(){
  if (document.querySelector('.omnihub-empty-cat')) return;
  var target = document.querySelector('#archive-container, .content-area .site-main, .content-area');
  if (!target) return;
  var box = document.createElement('div');
  box.innerHTML = <?php
      ob_start();
      omnihub_render_empty_category_card();
      echo wp_json_encode(ob_get_clean());
  ?>;
  var defErr = target.querySelector('.no-results, .error-404');
  if (defErr) { defErr.replaceWith(box.firstElementChild); }
  else { target.appendChild(box.firstElementChild); }
})();
</script>
        <?php
    }
}, 50);

/**
 * 5. Interactive, mobile-first Sarkari Exam Age Calculator shortcode ([omnihub_age_calculator]).
 *    Rendered via PHP so WordPress wp_kses never strips the <script>.
 */
add_shortcode('omnihub_age_calculator', function () {
    $today = current_time('Y-m-d');
    ob_start();
    ?>
<div class="ohd-age-wrap" style="max-width:580px;margin:10px auto 24px;background:#fff;border:1px solid #E2E8F0;border-radius:16px;padding:22px;box-shadow:0 6px 20px rgba(11,61,145,.07);">
  <p style="margin:0 0 14px;color:#475569;font-size:15px;">Apni Date of Birth aur official notification me di gayi age cut-off date daalein. Exact umar <strong>saal, mahine aur din</strong> me turant milegi.</p>
  <form id="ohd-age-form" onsubmit="return false;" style="display:grid;gap:14px;">
    <label style="display:block;font-weight:600;color:#0B3D91;font-size:14.5px;">Date of Birth (Janm Tithi)
      <input type="date" id="ohd-dob" required style="display:block;width:100%;margin-top:6px;padding:11px 12px;border:1px solid #CBD5E1;border-radius:10px;font-size:16px;box-sizing:border-box;">
    </label>
    <label style="display:block;font-weight:600;color:#0B3D91;font-size:14.5px;">Age as on Date (Cut-off Date)
      <input type="date" id="ohd-asof" value="<?php echo esc_attr($today); ?>" required style="display:block;width:100%;margin-top:6px;padding:11px 12px;border:1px solid #CBD5E1;border-radius:10px;font-size:16px;box-sizing:border-box;">
    </label>
    <div style="display:grid;grid-template-columns:1fr auto;gap:10px;margin-top:4px;">
      <button type="button" id="ohd-age-btn" style="background:#FF7A00;color:#fff;border:0;border-radius:10px;padding:12px 20px;font-weight:700;font-size:16px;cursor:pointer;min-height:46px;">Calculate Exact Age</button>
      <button type="button" id="ohd-age-reset" style="background:#F1F5F9;color:#0B3D91;border:1px solid #CBD5E1;border-radius:10px;padding:12px 16px;font-weight:600;font-size:14px;cursor:pointer;min-height:46px;">Reset</button>
    </div>
  </form>
  <div id="ohd-age-out" aria-live="polite" style="display:none;margin-top:18px;padding:16px;border-radius:12px;background:#EEFBF3;border:1px solid #BCE5CD;color:#0F172A;"></div>
  <p style="margin:14px 0 0;font-size:13px;color:#64748B;"><strong>Note:</strong> Category age relaxation (OBC, SC/ST, EWS, Female, PwD, Ex-Servicemen) ke liye hamesha official notification PDF check karein.</p>
</div>
<script>
(function(){
  var dobEl = document.getElementById('ohd-dob');
  var asEl  = document.getElementById('ohd-asof');
  var btn   = document.getElementById('ohd-age-btn');
  var rst   = document.getElementById('ohd-age-reset');
  var out   = document.getElementById('ohd-age-out');
  if (!btn || !dobEl || !asEl || !out) return;
  function calc() {
    if (!dobEl.value || !asEl.value) {
      out.style.display = 'block';
      out.style.background = '#FFF8C5';
      out.style.borderColor = '#D29922';
      out.innerHTML = '<strong>Kripya Date of Birth aur Cut-off Date dono chunein.</strong>';
      return;
    }
    var p1 = dobEl.value.split('-').map(Number);
    var p2 = asEl.value.split('-').map(Number);
    var d1 = new Date(Date.UTC(p1[0], p1[1] - 1, p1[2]));
    var d2 = new Date(Date.UTC(p2[0], p2[1] - 1, p2[2]));
    if (d2 < d1) {
      out.style.display = 'block';
      out.style.background = '#FBECEC';
      out.style.borderColor = '#C94141';
      out.innerHTML = '<strong>Cut-off date, Date of Birth se pehle nahi ho sakti.</strong>';
      return;
    }
    var y = p2[0] - p1[0];
    var m = p2[1] - p1[1];
    var d = p2[2] - p1[2];
    if (d < 0) {
      m -= 1;
      var prevMonthDays = new Date(Date.UTC(p2[0], p2[1] - 1, 0)).getUTCDate();
      d += prevMonthDays;
    }
    if (m < 0) { y -= 1; m += 12; }
    var totalDays = Math.floor((d2 - d1) / 86400000);
    var totalMonths = y * 12 + m;
    out.style.display = 'block';
    out.style.background = '#EEFBF3';
    out.style.borderColor = '#BCE5CD';
    out.innerHTML = '<div style="font-size:13px;color:#12A150;font-weight:700;text-transform:uppercase;">Aapki Exact Age</div>'
      + '<div style="font-size:24px;font-weight:800;color:#0B3D91;margin:4px 0 8px;">' + y + ' Years, ' + m + ' Months, ' + d + ' Days</div>'
      + '<div style="font-size:13.5px;color:#475569;">Total Months: <strong>' + totalMonths.toLocaleString('en-IN') + '</strong> &middot; Total Days: <strong>' + totalDays.toLocaleString('en-IN') + '</strong></div>';
  }
  btn.addEventListener('click', calc);
  rst.addEventListener('click', function(){
    dobEl.value = '';
    asEl.value = '<?php echo esc_js($today); ?>';
    out.style.display = 'none';
  });
})();
</script>
    <?php
    return ob_get_clean();
});

/**
 * 6. Render clean Rank Math breadcrumbs at the top of single posts & category pages when enabled.
 */
add_filter('the_content', function ($content) {
    if (!is_singular('post') || !function_exists('rank_math_get_breadcrumbs') || !is_main_query() || !in_the_loop()) {
        return $content;
    }
    $bc = rank_math_get_breadcrumbs();
    if (!$bc) {
        return $content;
    }
    return '<div class="ohd-breadcrumbs" style="font-size:13px;color:#5B6B7C;margin:0 0 12px;">' . $bc . '</div>' . $content;
}, 5);

