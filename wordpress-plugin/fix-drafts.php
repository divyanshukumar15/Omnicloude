<?php
/**
 * Safe WP-CLI polish script for OmniHub Daily drafts #2047 (IGIMS Patna Walk-in) & #2048 (Saran).
 * Keeps BOTH posts safely in `draft` status for owner review before publishing.
 *
 * Run via: wp eval-file fix-drafts.php
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

// 1. Draft #2047 (IGIMS Patna Senior Resident Walk-in Interview 12/01/2027)
$p2047 = get_post(2047);
if ($p2047 && $p2047->post_status === 'draft') {
    $c = $p2047->post_content;
    // Fix contradictory Vacancy row inside Walk-in Key Details (Overview already says Total Vacancies: 2).
    $c = preg_replace(
        '#(<tr>\s*<th>Vacancy</th>\s*<td>)[^<]*(</td>\s*</tr>)#iu',
        '$12$2',
        $c,
        1
    );
    wp_update_post(array(
        'ID'           => 2047,
        'post_name'    => 'igims-patna-senior-resident-walk-in-interview-jan-2027',
        'post_content' => $c,
    ));
    echo "POLISHED draft #2047 (slug + Vacancy row fixed, kept as draft)\n";
} else {
    echo "SKIP draft #2047 (missing or not draft)\n";
}

// 2. Draft #2048 (Saran Computer Operator Bharti 2026: 2 Pad)
$p2048 = get_post(2048);
if ($p2048 && $p2048->post_status === 'draft') {
    $c = $p2048->post_content;
    // Replace raw S3WaaS CDN hostname with the real district official portal URL (preserve actual PDF URLs!).
    $c = str_replace('href="https://cdn.s3waas.gov.in"', 'href="https://saran.nic.in"', $c);
    $c = str_replace('>cdn.s3waas.gov.in</a>', '>saran.nic.in</a>', $c);
    $c = str_replace('Official website cdn.s3waas.gov.in', 'Official website saran.nic.in', $c);
    wp_update_post(array(
        'ID'           => 2048,
        'post_name'    => 'saran-computer-operator-bharti-2026-2-posts',
        'post_content' => $c,
    ));
    echo "POLISHED draft #2048 (slug + saran.nic.in portal fixed, kept as draft)\n";
} else {
    echo "SKIP draft #2048 (missing or not draft)\n";
}

wp_cache_flush();
echo "FIX_DRAFTS: OK\n";
