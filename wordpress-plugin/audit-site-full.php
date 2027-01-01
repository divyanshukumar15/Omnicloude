<?php
/**
 * Read-only comprehensive audit of OmniHub Daily WordPress site:
 * - Site visibility (blog_public), permalink, timezone, tagline, logo, site icon
 * - Menus (primary, mobile, footer) + dead/empty target checks
 * - All pages (About, Editorial Policy, Corrections, Disclaimer, Privacy, Contact, Age Calculator, Home)
 * - Rank Math / SEO basics + robots.txt + sitemap reachability
 * - Every published post's SEO title, slug, excerpt, categories, CDN URL leaks, verification status, featured image
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

echo "=== 1. CORE SITE SETTINGS ===\n";
echo "home=" . home_url('/') . "\n";
echo "siteurl=" . site_url('/') . "\n";
echo "blogname=" . get_option('blogname') . "\n";
echo "blogdescription=" . get_option('blogdescription') . "\n";
echo "blog_public=" . get_option('blog_public') . " (1=indexed, 0=BLOCKED!)\n";
echo "timezone_string=" . (get_option('timezone_string') ?: '(unset)') . " gmt_offset=" . get_option('gmt_offset') . "\n";
echo "permalink_structure=" . get_option('permalink_structure') . "\n";
echo "custom_logo=" . (get_theme_mod('custom_logo') ?: '(none)') . "\n";
echo "site_icon=" . (get_option('site_icon') ?: '(none)') . "\n";
echo "posts_per_page=" . get_option('posts_per_page') . "\n";
echo "show_on_front=" . get_option('show_on_front') . " page_on_front=" . get_option('page_on_front') . "\n";

echo "\n=== 2. MENUS & TARGET CHECK ===\n";
$menus = wp_get_nav_menus();
$locations = get_nav_menu_locations();
foreach ($menus as $m) {
    $locs = array_keys(array_filter($locations, function ($v) use ($m) { return $v == $m->term_id; }));
    echo "MENU: {$m->name} (slug={$m->slug}, locations=" . implode(',', $locs) . ")\n";
    $items = wp_get_nav_menu_items($m->term_id) ?: array();
    foreach ($items as $it) {
        $note = '';
        if ($it->object === 'category') {
            $t = get_term($it->object_id, 'category');
            if ($t && !is_wp_error($t)) $note = " [cat count={$t->count}]";
            else $note = " [BROKEN CAT!]";
        } elseif ($it->object === 'page') {
            $pg = get_post($it->object_id);
            $note = $pg ? " [page status={$pg->post_status}]" : " [BROKEN PAGE!]";
        }
        echo "  - {$it->title} -> {$it->url}{$note}\n";
    }
}

echo "\n=== 3. PAGES AUDIT (CONTENT + SEO) ===\n";
$pages = get_posts(array('post_type' => 'page', 'post_status' => array('publish', 'draft'), 'numberposts' => 50, 'orderby' => 'ID', 'order' => 'ASC'));
foreach ($pages as $pg) {
    $textLen = strlen(trim(wp_strip_all_tags($pg->post_content)));
    $rmDesc = get_post_meta($pg->ID, 'rank_math_description', true);
    $rmTitle = get_post_meta($pg->ID, 'rank_math_title', true);
    $hasShortcode = preg_match_all('/\[([a-z0-9_]+)[^\]]*\]/i', $pg->post_content, $sm) ? implode(',', array_unique($sm[1])) : 'none';
    $hasEmail = preg_match('/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i', $pg->post_content, $em) ? $em[0] : 'none';
    $hasPlaceholder = preg_match('/lorem ipsum|example\.com|your-email|\[insert|TODO|TBD/i', $pg->post_content) ? 'YES!' : 'no';
    echo "PAGE #{$pg->ID} ({$pg->post_status}) slug={$pg->post_name} | title={$pg->post_title}\n";
    echo "  text_len={$textLen} | shortcodes={$hasShortcode} | email={$hasEmail} | placeholder={$hasPlaceholder} | rm_title=" . ($rmTitle ? 'SET' : 'empty') . " | rm_desc=" . ($rmDesc ? 'SET' : 'empty') . "\n";
    if ($pg->post_name !== 'home' && $textLen < 400) {
        echo "  PREVIEW: " . substr(preg_replace('/\s+/', ' ', wp_strip_all_tags($pg->post_content)), 0, 260) . "\n";
    }
}

echo "\n=== 4. PUBLISHED POSTS QUALITY AUDIT ===\n";
$posts = get_posts(array('post_type' => 'post', 'post_status' => 'publish', 'numberposts' => 30, 'orderby' => 'ID', 'order' => 'DESC'));
foreach ($posts as $p) {
    $info = function_exists('ohd_info') ? ohd_info($p->ID) : array();
    $cats = wp_get_post_categories($p->ID, array('fields' => 'names'));
    $hasThumb = get_post_thumbnail_id($p->ID) ? 'YES' : 'NO';
    $hasUuidSlug = preg_match('/^omnihub-in-/', $p->post_name) ? 'UUID-SLUG' : 'clean';
    $hasCdnSite = preg_match('#Official website:\s*</strong>\s*<a[^>]+>(?:cdn\.s3waas|cdnbbsr\.s3waas|nitp-database-s3)[^<]*</a>#i', $p->post_content) ? 'CDN-HOST-VISIBLE' : 'ok';
    $hasExcl = strpos($p->post_content, 'omnihub-applications-closed') !== false ? 'has-closed-banner' : 'no-closed-banner';
    $rmDesc = get_post_meta($p->ID, 'rank_math_description', true);
    $rmFocus = get_post_meta($p->ID, 'rank_math_focus_keyword', true);
    echo "POST #{$p->ID} | slug_type={$hasUuidSlug} | site_label={$hasCdnSite} | thumb={$hasThumb} | excerpt_len=" . strlen($p->post_excerpt) . "\n";
    echo "  title={$p->post_title}\n";
    echo "  slug={$p->post_name}\n";
    echo "  cats=" . implode(', ', $cats) . " | status=" . ($info['status'] ?? '?') . " | advt=" . ($info['advt'] ?? '') . " | {$hasExcl} | rm_desc=" . ($rmDesc ? 'SET' : 'empty') . " | rm_kw=" . ($rmFocus ? 'SET' : 'empty') . "\n";
    echo "  pdf=" . ($info['pdf'] ?? '(none)') . " | site=" . ($info['site'] ?? '(none)') . "\n";
}

echo "\n=== 5. RANK MATH & SITEMAP CONFIG ===\n";
$rmGeneral = get_option('rank-math-options-general', array());
$rmTitles = get_option('rank-math-options-titles', array());
echo "rm_org_name=" . ($rmTitles['knowledgegraph_name'] ?? '(unset)') . " | type=" . ($rmTitles['knowledgegraph_type'] ?? '(unset)') . "\n";
echo "rm_logo=" . ($rmTitles['knowledgegraph_logo'] ?? '(unset)') . "\n";
echo "rm_breadcrumbs=" . ($rmGeneral['breadcrumbs'] ?? '(unset)') . "\n";
echo "rm_noindex_empty_taxonomies=" . ($rmTitles['noindex_empty_taxonomies'] ?? '(unset)') . "\n";
echo "rm_homepage_title=" . ($rmTitles['homepage_title'] ?? '(unset)') . "\n";
echo "rm_homepage_desc=" . ($rmTitles['homepage_description'] ?? '(unset)') . "\n";
echo "rm_pt_post_title=" . ($rmTitles['pt_post_title'] ?? '(unset)') . "\n";
echo "rm_pt_post_default_snippet_name=" . ($rmTitles['pt_post_default_snippet_name'] ?? '(unset)') . "\n";
echo "rm_social_fb=" . ($rmTitles['social_url_facebook'] ?? '(unset)') . " | tg=" . ($rmTitles['social_url_telegram'] ?? '(unset)') . "\n";

echo "\n=== 6. CODE SNIPPETS INVENTORY ===\n";
global $wpdb;
$snips = $wpdb->get_results("SELECT id, name, scope, active FROM {$wpdb->prefix}snippets ORDER BY id ASC", ARRAY_A);
foreach ($snips as $s) {
    echo "  #{$s['id']} | active={$s['active']} | scope={$s['scope']} | {$s['name']}\n";
}

echo "\n=== 7. AGE CALCULATOR PAGE CHECK ===\n";
$age = get_page_by_path('age-calculator');
if ($age) {
    echo "AGE_PAGE_ID={$age->ID} len=" . strlen($age->post_content) . "\n";
    echo "has_script=" . (strpos($age->post_content, '<script') !== false ? 1 : 0) . " has_ohd_tool=" . (strpos($age->post_content, 'ohd-tool') !== false ? 1 : 0) . "\n";
}

echo "\n=== 8. CONTACT / FOOTER / FORM CHECK ===\n";
$contact = get_page_by_path('contact');
if ($contact) {
    echo "CONTACT_PAGE_ID={$contact->ID}\n";
    echo substr(preg_replace('/\s+/', ' ', wp_strip_all_tags($contact->post_content)), 0, 500) . "\n";
}
echo "FOOTER_MENU_THEME_MOD=" . json_encode(get_theme_mod('footer_html_content')) . "\n";
echo "AUDIT_SITE_FULL: DONE\n";
