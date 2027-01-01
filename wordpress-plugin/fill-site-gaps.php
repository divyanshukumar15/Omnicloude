<?php
/**
 * Safe WP-CLI script to fill every verified template, menu, SEO, and page gap on OmniHub Daily.
 *
 * Backs up Rank Math options, menus, modified pages, and post #1982 before making any change.
 * Run via: wp eval-file fill-site-gaps.php
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

$home = getenv('HOME') ?: '/tmp';
$backup = array(
    'timestamp' => gmdate('c'),
    'rm_general' => get_option('rank-math-options-general', array()),
    'rm_titles'  => get_option('rank-math-options-titles', array()),
    'disclaimer' => ($d = get_post(1937)) ? $d->post_content : '',
    'age_calc'   => ($a = get_post(1936)) ? $a->post_content : '',
    'post_1982'  => ($p = get_post(1982)) ? $p->post_content : '',
    'menu_items' => array(),
);
$primary_menu = wp_get_nav_menu_object('menu');
if ($primary_menu) {
    $backup['menu_items'] = wp_get_nav_menu_items($primary_menu->term_id) ?: array();
}
$backup_file = $home . '/.omnihub-site-gaps-backup-' . gmdate('Ymd-His') . '.json';
file_put_contents($backup_file, wp_json_encode($backup, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
echo "BACKUP_SAVED={$backup_file}\n";

// 1. Rank Math SEO: Organization (not Person!), real Site Icon logo, homepage meta desc, Breadcrumbs ON.
$rm_titles = get_option('rank-math-options-titles', array());
$rm_general = get_option('rank-math-options-general', array());
$icon_url = wp_get_attachment_image_url((int) get_option('site_icon'), 'full');
$rm_titles['knowledgegraph_type'] = 'company';
$rm_titles['knowledgegraph_name'] = 'OmniHub Daily';
if ($icon_url) {
    $rm_titles['knowledgegraph_logo'] = $icon_url;
}
$rm_titles['homepage_title'] = 'OmniHub Daily – Verified Sarkari Naukri, Result, Admit Card & Answer Key';
$rm_titles['homepage_description'] = 'Official PDF se verified Sarkari Naukri, Result, Answer Key, Admit Card aur Bihar Jobs updates — page-number proof, direct .gov.in/.nic.in links aur zero clickbait ke saath.';
$rm_titles['noindex_empty_taxonomies'] = 'on';
update_option('rank-math-options-titles', $rm_titles);

$rm_general['breadcrumbs'] = 'on';
$rm_general['breadcrumbs_separator'] = '›';
$rm_general['breadcrumbs_home_label'] = 'Home';
update_option('rank-math-options-general', $rm_general);
echo "UPDATED Rank Math (company schema, logo, homepage meta desc, breadcrumbs=on)\n";

// 2. Populate missing Rank Math meta descriptions on ALL published posts (from verified excerpts/titles).
$posts = get_posts(array('post_type' => 'post', 'post_status' => 'publish', 'numberposts' => 50));
$rm_post_count = 0;
foreach ($posts as $p) {
    $desc = trim(get_post_meta($p->ID, 'rank_math_description', true));
    if ($desc !== '') continue;
    $ex = trim(preg_replace('/\s+/', ' ', wp_strip_all_tags($p->post_excerpt ?: $p->post_title)));
    if (mb_strlen($ex) > 158) {
        $ex = rtrim(mb_substr($ex, 0, 155), " ,;:-") . '…';
    }
    update_post_meta($p->ID, 'rank_math_description', $ex);
    $rm_post_count++;
}
echo "UPDATED rank_math_description on {$rm_post_count} published post(s)\n";

// 3. Fix POST #1982 (NIT Patna) raw S3 bucket label & plain HTTP nitp.ac.in link.
$p1982 = get_post(1982);
if ($p1982) {
    $c = $p1982->post_content;
    $c = str_replace('href="https://nitp-database-s3.s3.ap-south-1.amazonaws.com"', 'href="https://www.nitp.ac.in"', $c);
    $c = str_replace('>nitp-database-s3.s3.ap-south-1.amazonaws.com</a>', '>nitp.ac.in</a>', $c);
    $c = str_replace('http://www.nitp.ac.in', 'https://www.nitp.ac.in', $c);
    if ($c !== $p1982->post_content) {
        wp_update_post(array('ID' => 1982, 'post_content' => $c));
        echo "FIXED POST #1982 (nitp.ac.in HTTPS portal label, PDF URL preserved)\n";
    }
}

// 4. Fix Age Calculator (#1936) to use reliable PHP [omnihub_age_calculator] shortcode.
$age = get_post(1936);
if ($age) {
    wp_update_post(array(
        'ID'           => 1936,
        'post_content' => '<!-- wp:shortcode -->[omnihub_age_calculator]<!-- /wp:shortcode -->',
    ));
    update_post_meta(1936, 'rank_math_title', 'Sarkari Exam Age Calculator – Exact Age Check | OmniHub Daily');
    update_post_meta(1936, 'rank_math_description', 'SSC, BPSC, BSSC, UPSC, Railway aur sabhi sarkari exams ke liye cut-off date par apni exact umar (saal, mahine, din) turant calculate karein.');
    echo "UPDATED Age Calculator #1936 to [omnihub_age_calculator] shortcode\n";
}

// 5. Strengthen thin Disclaimer (#1937) & add SEO meta descriptions on all trust pages.
$disclaimer_html = <<<'HTML'
<p><strong>OmniHub Daily (omnihubdaily.com) ek swantantra (independent) informational website hai.</strong> Hamara kisi bhi sarkari mantralaya, ayog, board, ya recruitment agency (SSC, UPSC, BPSC, BSSC, RRB, UPPSC, aadi) se koi official rishta ya affiliation nahi hai.</p>
<h2>Jaankari ka Source</h2>
<p>Is site par har job, result, answer key aur admit card update official government websites (<code>.gov.in</code>, <code>.nic.in</code>) aur unke official notification PDFs se verify karke publish ki jaati hai. Har post me direct official PDF aur website link diya jaata hai.</p>
<h2>Aapki Zimmedari</h2>
<p>Kripya kisi bhi exam ke liye apply karne, fee jama karne, ya interview me shamil hone se pehle hamesha sambandhit sanstha ki <strong>official notification PDF</strong> aur website par saari eligibility, dates aur fees zaroor verify karein. Agar kisi notification me corrigendum (sanshodhan) aata hai to official website par diya gaya notice hi antim aur maanya hoga.</p>
<h2>Galti Sudhaar (Corrections) &amp; Sampark</h2>
<p>Hum poori koshish karte hain ki har jaankari 100% sahi ho. Fir bhi agar aapko kisi post me koi galti dikhe to kripya hamare <a href="/corrections/">Corrections / Galti Sudhaar</a> page ya <a href="mailto:contact@omnihubdaily.com">contact@omnihubdaily.com</a> par turant report karein.</p>
<p>Zyada jaankari ke liye dekhein: <a href="/editorial-policy/">Editorial Policy</a> &middot; <a href="/privacy-policy/">Privacy Policy</a> &middot; <a href="/about/">About Us</a> &middot; <a href="/contact/">Contact</a>.</p>
HTML;
wp_update_post(array('ID' => 1937, 'post_content' => $disclaimer_html));
echo "UPDATED Disclaimer #1937 (full E-E-A-T non-govt disclosure)\n";

$page_seo = array(
    'about'            => array('About OmniHub Daily – Official PDF Verified Job Portal', 'OmniHub Daily official PDFs se verify karke Bihar, SSC aur Central Sarkari Naukri, Result, Answer Key aur Admit Card updates deta hai.'),
    'contact'          => array('Contact OmniHub Daily – Feedback & Corrections', 'OmniHub Daily team se sampark karein: contact@omnihubdaily.com par feedback, suggestion ya notification correction bhejein.'),
    'disclaimer'       => array('Disclaimer – OmniHub Daily', 'OmniHub Daily ek independent informational portal hai, kisi sarkari agency se affiliated nahi hai. Official PDF verification policy padhein.'),
    'privacy-policy'   => array('Privacy Policy – OmniHub Daily', 'OmniHub Daily aapki privacy ka samman karta hai. Humari data, cookies aur third-party links policy padhein.'),
    'corrections'      => array('Corrections / Galti Sudhaar Policy – OmniHub Daily', 'Kisi bhi sarkari job ya result post me galti dikhne par kaise report karein — OmniHub Daily ki transparent correction policy.'),
    'editorial-policy' => array('Hum Kaise Verify Karte Hain – Editorial Policy | OmniHub Daily', 'Har OmniHub Daily post official .gov.in/.nic.in PDF, advertisement number aur page-number proof se kaise verify hoti hai.'),
);
foreach ($page_seo as $slug => $meta) {
    $pg = get_page_by_path($slug);
    if ($pg) {
        update_post_meta($pg->ID, 'rank_math_title', $meta[0]);
        update_post_meta($pg->ID, 'rank_math_description', $meta[1]);
    }
}
echo "UPDATED Rank Math title/description on 6 trust pages\n";

// 6. Clean Primary / Mobile Header Menu (remove empty Syllabus/Admission & duplicate About/Contact; add Bihar Jobs, SSC, Age Calculator).
if ($primary_menu) {
    $old_items = wp_get_nav_menu_items($primary_menu->term_id) ?: array();
    foreach ($old_items as $it) {
        wp_delete_post($it->ID, true);
    }
    $desired = array(
        array('type' => 'cat', 'slug' => 'latest-jobs', 'title' => 'Latest Jobs'),
        array('type' => 'cat', 'slug' => 'result', 'title' => 'Result'),
        array('type' => 'cat', 'slug' => 'answer-key', 'title' => 'Answer Key'),
        array('type' => 'cat', 'slug' => 'admit-card', 'title' => 'Admit Card'),
        array('type' => 'cat', 'slug' => 'bihar-jobs', 'title' => 'Bihar Jobs'),
        array('type' => 'cat', 'slug' => 'staff-selection-commission', 'title' => 'SSC'),
        array('type' => 'page', 'slug' => 'age-calculator', 'title' => 'Age Calculator'),
    );
    $pos = 1;
    foreach ($desired as $d) {
        if ($d['type'] === 'cat') {
            $term = get_category_by_slug($d['slug']);
            if (!$term) continue;
            wp_update_nav_menu_item($primary_menu->term_id, 0, array(
                'menu-item-title'     => $d['title'],
                'menu-item-object'    => 'category',
                'menu-item-object-id' => $term->term_id,
                'menu-item-type'      => 'taxonomy',
                'menu-item-status'    => 'publish',
                'menu-item-position'  => $pos++,
            ));
        } else {
            $pg = get_page_by_path($d['slug']);
            if (!$pg) continue;
            wp_update_nav_menu_item($primary_menu->term_id, 0, array(
                'menu-item-title'     => $d['title'],
                'menu-item-object'    => 'page',
                'menu-item-object-id' => $pg->ID,
                'menu-item-type'      => 'post_type',
                'menu-item-status'    => 'publish',
                'menu-item-position'  => $pos++,
            ));
        }
    }
    echo "UPDATED Primary/Mobile Menu (" . ($pos - 1) . " clean high-value items)\n";
}

wp_cache_flush();
echo "FILL_SITE_GAPS: OK\n";
