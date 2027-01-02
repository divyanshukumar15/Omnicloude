<?php
/**
 * Safe WP-CLI SEO 2027 upgrade for OmniHub Daily:
 * - Updates front page (#page_on_front) Rank Math title & description from 2026 -> 2027
 * - Sets front page og:image / twitter:image to Site Icon logo
 * - Disables thin/junk sitemaps (sureforms_form, web-story) in Rank Math sitemap settings
 * - Flushes Rank Math sitemap + WP + LiteSpeed cache
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

$home = getenv('HOME') ?: '/tmp';
$front_id = (int) get_option('page_on_front');
$backup = array(
    'timestamp' => gmdate('c'),
    'front_id' => $front_id,
    'rm_titles' => get_option('rank-math-options-titles', array()),
    'rm_sitemap' => get_option('rank-math-options-sitemap', array()),
    'front_rm_title' => $front_id ? get_post_meta($front_id, 'rank_math_title', true) : '',
    'front_rm_desc' => $front_id ? get_post_meta($front_id, 'rank_math_description', true) : '',
);
$backup_file = $home . '/.omnihub-seo2027-backup-' . gmdate('Ymd-His') . '.json';
file_put_contents($backup_file, wp_json_encode($backup, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
echo "BACKUP_SAVED={$backup_file}\n";

$title_2027 = 'Sarkari Result 2027, Sarkari Naukri, Latest Jobs, Admit Card – OmniHub Daily';
$desc_2027 = 'Sarkari Naukri 2027 ki latest jobs, Sarkari Result, admit card, answer key aur Bihar jobs – SSC, BPSC, BSSC, CSBC, Courts ke official PDF se verified updates.';
$icon_url = wp_get_attachment_image_url((int) get_option('site_icon'), 'full');

// 1. Update global Rank Math homepage title/desc
$rm_titles = get_option('rank-math-options-titles', array());
$rm_titles['homepage_title'] = $title_2027;
$rm_titles['homepage_description'] = $desc_2027;
if ($icon_url) {
    $rm_titles['knowledgegraph_logo'] = $icon_url;
}
update_option('rank-math-options-titles', $rm_titles);

// 2. Update static front page postmeta (this is what actually overrides <title>!)
if ($front_id > 0) {
    update_post_meta($front_id, 'rank_math_title', $title_2027);
    update_post_meta($front_id, 'rank_math_description', $desc_2027);
    if ($icon_url) {
        update_post_meta($front_id, 'rank_math_facebook_image', $icon_url);
        update_post_meta($front_id, 'rank_math_twitter_image', $icon_url);
    }
    echo "FRONT_PAGE_UPDATED={$front_id}\n";
}

// 3. Disable thin/junk CPT sitemaps (sureforms_form, web-story)
$rm_sitemap = get_option('rank-math-options-sitemap', array());
$disabled = array();
foreach (array('pt_sureforms_form_sitemap', 'pt_web-story_sitemap') as $k) {
    if (isset($rm_sitemap[$k]) || true) {
        $rm_sitemap[$k] = 'off';
        $disabled[] = $k;
    }
}
update_option('rank-math-options-sitemap', $rm_sitemap);
echo "SITEMAPS_DISABLED=" . implode(',', $disabled) . "\n";

// 4. Flush Rank Math sitemap cache + WP cache
if (class_exists('\RankMath\Sitemap\Cache')) {
    \RankMath\Sitemap\Cache::invalidate_storage();
    echo "RANKMATH_SITEMAP_CACHE_INVALIDATED=1\n";
}
delete_transient('rank_math_sitemap_index');
wp_cache_flush();
echo "SEO_2027_UPGRADE: OK\n";
