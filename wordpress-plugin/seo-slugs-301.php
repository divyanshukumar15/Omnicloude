<?php
/**
 * Safe idempotent SEO slug upgrade for the 6 legacy UUID-slug published posts.
 * WordPress automatically stores `_wp_old_slug` and issues HTTP 301 redirects via
 * `wp_old_slug_redirect()`, preserving every existing link and Google signal.
 *
 * Run via: wp eval-file seo-slugs-301.php
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

$map = array(
    'omnihub-in-bihar-nit-patna-rec-d21d758e48e999608c61b74e-f006cc96b35f' => 'nit-patna-cse-temporary-faculty-walk-in-dec-2026',
    'omnihub-in-central-ssc-rec-5741885f192de4df2fa2dfdd-4aad98dd2b10'    => 'ssc-stenographer-grade-c-d-2026-result',
    'omnihub-in-central-ssc-rec-0110a6de3171cf866bd699e6-88205330ac57'    => 'ssc-delhi-police-constable-2025-final-result',
    'omnihub-in-central-ssc-rec-03a3532a7b1d3e37c7fd9129-655d5a060843'    => 'ssc-coast-guard-cgept-01-27-02-27-answer-key',
    'omnihub-in-central-ssc-rec-850667b5d97f6aa025193708-c681003f2937'    => 'ssc-ssa-udc-ldce-2025-paper-1-result',
    'omnihub-in-central-ssc-rec-2a30bb522b322dec546bae31-ce4d76038d3d'    => 'ssc-delhi-police-si-capf-2026-answer-key',
);

$updated = 0;
$skipped = 0;

foreach ($map as $old_slug => $new_slug) {
    $already = get_page_by_path($new_slug, OBJECT, 'post');
    if ($already) {
        echo "SKIP already_exists new={$new_slug} id={$already->ID}\n";
        $skipped++;
        continue;
    }

    $post = get_page_by_path($old_slug, OBJECT, 'post');
    if (!$post) {
        echo "SKIP not_found old={$old_slug}\n";
        $skipped++;
        continue;
    }

    // Explicitly store _wp_old_slug before changing post_name for guaranteed 301 redirect.
    $old_slugs = get_post_meta($post->ID, '_wp_old_slug', false);
    if (!in_array($old_slug, $old_slugs, true)) {
        add_post_meta($post->ID, '_wp_old_slug', $old_slug);
    }

    $res = wp_update_post(array(
        'ID'        => $post->ID,
        'post_name' => $new_slug,
    ), true);

    if (is_wp_error($res)) {
        fwrite(STDERR, "ERROR id={$post->ID} old={$old_slug}: " . $res->get_error_message() . "\n");
        exit(1);
    }

    echo "RENAMED id={$post->ID} {$old_slug} -> {$new_slug} url=" . get_permalink($post->ID) . "\n";
    $updated++;
}

flush_rewrite_rules();
wp_cache_flush();
echo "SEO_SLUGS_301: OK updated={$updated} skipped={$skipped}\n";
