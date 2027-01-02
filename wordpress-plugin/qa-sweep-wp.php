<?php
/**
 * One-time & repeatable WordPress QA sweep for OmniHub Daily.
 *
 * - Normalizes PDF ligatures (Ɵ/ɵ/ﬁ/ﬂ/ﬀ/ﬃ/ﬄ/) in all published posts (title/excerpt/content)
 *   AND all media attachments (post_title, post_excerpt, _wp_attachment_image_alt).
 * - Clears bogus bare 1-2 digit omnihub_advertisement_number meta values (e.g. "2").
 * - Reports a complete QA audit across all published posts (missing featured, PDF-url=1, ligatures, bad advt meta).
 *
 * Run via: wp eval-file qa-sweep-wp.php
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

$map_from = array("\u{019f}", "\u{0275}", "\u{019e}", "\u{fb01}", "\u{fb02}", "\u{fb00}", "\u{fb03}", "\u{fb04}", "\u{fffd}");
$map_to   = array('ti',       'ti',       'ti',       'fi',       'fl',       'ff',       'ffi',      'ffl',      '');

$fix_str = function ($s) use ($map_from, $map_to) {
    if (!is_string($s) || $s === '') {
        return $s;
    }
    return str_replace($map_from, $map_to, $s);
};

$posts = get_posts(array(
    'post_type'      => 'post',
    'post_status'    => array('publish', 'draft'),
    'posts_per_page' => -1,
));

$fixed_posts = 0;
$fixed_alt = 0;
$fixed_advt = 0;
$missing_featured = 0;
$pdf_url_bug = 0;
$still_bad_ids = array();

foreach ($posts as $p) {
    $updates = array('ID' => $p->ID);
    $changed = false;

    foreach (array('post_title', 'post_excerpt', 'post_content') as $col) {
        $old = (string) $p->$col;
        $new = $fix_str($old);
        if ($new !== $old) {
            $updates[$col] = $new;
            $changed = true;
        }
    }

    if ($changed) {
        $res = wp_update_post($updates, true);
        if (!is_wp_error($res)) {
            $fixed_posts++;
            echo "FIXED_POST={$p->ID}\n";
        } else {
            echo "ERR_POST={$p->ID} msg=" . $res->get_error_message() . "\n";
        }
    }

    // Clear bogus bare 1-2 digit advertisement number meta (e.g. "2" on #2071).
    $advt_meta = trim((string) get_post_meta($p->ID, 'omnihub_advertisement_number', true));
    if ($advt_meta !== '' && (preg_match('/^\d{1,2}$/', $advt_meta) || preg_match('/^(?:n\/?a|nil|none|-+)$/i', $advt_meta))) {
        delete_post_meta($p->ID, 'omnihub_advertisement_number');
        $fixed_advt++;
        echo "CLEARED_BAD_ADVT post={$p->ID} old=\"{$advt_meta}\"\n";
    }

    // Check featured image attachment title/excerpt/alt.
    $thumb_id = (int) get_post_thumbnail_id($p->ID);
    if ($p->post_status === 'publish' && $thumb_id <= 0) {
        $missing_featured++;
    }
    if ($thumb_id > 0) {
        $att = get_post($thumb_id);
        if ($att) {
            $att_updates = array('ID' => $thumb_id);
            $att_changed = false;
            foreach (array('post_title', 'post_excerpt') as $col) {
                $old = (string) $att->$col;
                $new = $fix_str($old);
                if ($new !== $old) {
                    $att_updates[$col] = $new;
                    $att_changed = true;
                }
            }
            if ($att_changed) {
                wp_update_post($att_updates);
                echo "FIXED_ATT_POST post={$p->ID} att={$thumb_id}\n";
            }
        }
        $old_alt = (string) get_post_meta($thumb_id, '_wp_attachment_image_alt', true);
        $new_alt = $fix_str($old_alt);
        if ($new_alt !== $old_alt) {
            update_post_meta($thumb_id, '_wp_attachment_image_alt', $new_alt);
            $fixed_alt++;
            echo "FIXED_ALT post={$p->ID} att={$thumb_id} old=\"{$old_alt}\" new=\"{$new_alt}\"\n";
        }
    }

    $fresh_content = (string) get_post_field('post_content', $p->ID);
    if (strpos($fresh_content, 'PDF-url=1') !== false) {
        $pdf_url_bug++;
    }
    $check_blob = get_post_field('post_title', $p->ID) . ' ' . $fresh_content . ' ' . get_post_meta($thumb_id, '_wp_attachment_image_alt', true);
    if (preg_match('/[\x{019f}\x{0275}\x{019e}\x{fb01}-\x{fb04}\x{fffd}]/u', $check_blob)) {
        $still_bad_ids[] = $p->ID;
    }
}

// Also sweep any unattached or older media attachments in wp_posts.
$atts = get_posts(array(
    'post_type'      => 'attachment',
    'post_status'    => 'inherit',
    'posts_per_page' => -1,
));
$fixed_extra_att = 0;
foreach ($atts as $att) {
    $old_alt = (string) get_post_meta($att->ID, '_wp_attachment_image_alt', true);
    $new_alt = $fix_str($old_alt);
    if ($new_alt !== $old_alt) {
        update_post_meta($att->ID, '_wp_attachment_image_alt', $new_alt);
        $fixed_extra_att++;
    }
    $old_title = (string) $att->post_title;
    $new_title = $fix_str($old_title);
    if ($new_title !== $old_title) {
        wp_update_post(array('ID' => $att->ID, 'post_title' => $new_title));
        $fixed_extra_att++;
    }
}

wp_cache_flush();
echo sprintf(
    "QA_SWEEP_SUMMARY scanned=%d fixed_posts=%d fixed_alt=%d fixed_extra_att=%d fixed_advt=%d missing_featured=%d pdf_url_bug=%d still_bad=%s\n",
    count($posts),
    $fixed_posts,
    $fixed_alt,
    $fixed_extra_att,
    $fixed_advt,
    $missing_featured,
    $pdf_url_bug,
    empty($still_bad_ids) ? 'NONE' : implode(',', $still_bad_ids)
);
if (!empty($still_bad_ids) || $pdf_url_bug > 0) {
    exit(1);
}
echo "QA_SWEEP_WP: OK\n";
