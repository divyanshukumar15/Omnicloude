<?php
/**
 * Idempotently creates/updates high-value free student tool pages on OmniHub Daily:
 *   1. /photo-resizer/  -> [omnihub_photo_resizer]  (100% browser-side, zero upload Photo & Signature KB compressor)
 *   2. /saved-jobs/     -> [omnihub_saved_jobs]     (Zero-login localStorage Saved Jobs & Deadline Tracker)
 *
 * Run via: wp eval-file ensure-tools-pages.php
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

$pages = array(
    array(
        'slug'    => 'photo-resizer',
        'title'   => 'Photo & Signature Resizer (KB Compressor)',
        'content' => '[omnihub_photo_resizer]',
        'seo_title' => 'Photo & Signature Resizer for SSC, BPSC, Railway (20KB–50KB) | OmniHub Daily',
        'seo_desc'  => 'Free 100% private Photo & Signature Resizer & KB Compressor for Sarkari forms (SSC, BPSC, BSSC, RRB, UPSC). Zero upload, instant JPG resize directly in your browser.',
    ),
    array(
        'slug'    => 'saved-jobs',
        'title'   => 'Saved Jobs & Deadline Tracker',
        'content' => '[omnihub_saved_jobs]',
        'seo_title' => 'Saved Jobs & My Exam Deadline Tracker | OmniHub Daily',
        'seo_desc'  => 'Track your bookmarked Sarkari Naukri forms, walk-in interviews, last dates, results, and answer keys in one clean dashboard — no login required.',
    ),
);

foreach ($pages as $cfg) {
    $existing = get_page_by_path($cfg['slug'], OBJECT, 'page');
    if ($existing) {
        $id = $existing->ID;
        wp_update_post(array(
            'ID'           => $id,
            'post_title'   => $cfg['title'],
            'post_content' => $cfg['content'],
            'post_status'  => 'publish',
        ));
        echo "UPDATED_PAGE slug={$cfg['slug']} id={$id} url=" . get_permalink($id) . "\n";
    } else {
        $id = wp_insert_post(array(
            'post_type'    => 'page',
            'post_name'    => $cfg['slug'],
            'post_title'   => $cfg['title'],
            'post_content' => $cfg['content'],
            'post_status'  => 'publish',
            'comment_status' => 'closed',
        ), true);
        if (is_wp_error($id)) {
            fwrite(STDERR, "ERROR creating {$cfg['slug']}: " . $id->get_error_message() . "\n");
            exit(1);
        }
        echo "CREATED_PAGE slug={$cfg['slug']} id={$id} url=" . get_permalink($id) . "\n";
    }
    update_post_meta($id, 'rank_math_title', $cfg['seo_title']);
    update_post_meta($id, 'rank_math_description', $cfg['seo_desc']);
    if ($cfg['slug'] === 'saved-jobs') {
        // Personal localStorage tracker page — keep clean out of Google index (not thin content)
        update_post_meta($id, 'rank_math_robots', array('noindex', 'follow'));
    } else {
        // Photo Resizer is a high-intent evergreen SEO tool page!
        update_post_meta($id, 'rank_math_robots', array('index', 'follow'));
    }
}

flush_rewrite_rules();
wp_cache_flush();
echo "ENSURE_TOOLS_PAGES: OK\n";
