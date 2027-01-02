<?php
/**
 * Targeted QA fix for live posts #2071 (IGIMS Surgical Gastroenterology — Expired 31/12/2026)
 * and #2075 (SSC JSA/LDC LDCE 2025 Result — OCR ligature typo `CompeƟƟve` -> `Competitive`).
 *
 * All #2071 facts strictly verified from official PDF 179731590963.pdf (pages 1–5).
 * Run via: wp eval-file fix-live-2071-2075.php
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

// 1. Fix #2075 OCR ligature typo (`Ɵ` U+019F -> `ti`) in title, body, excerpt, and Rank Math meta.
$p2075 = get_post(2075);
if ($p2075 && stripos($p2075->post_title, 'Junior') !== false) {
    $new_title = 'SSC JSA / LDC Grade LDCE 2025 Result Jaari';
    $clean_content = str_replace(array("\u{019F}", 'Ɵ', 'CompeƟƟve'), array('ti', 'ti', 'Competitive'), $p2075->post_content);
    $clean_excerpt = str_replace(array("\u{019F}", 'Ɵ', 'CompeƟƟve'), array('ti', 'ti', 'Competitive'), $p2075->post_excerpt);
    wp_update_post(array(
        'ID'           => 2075,
        'post_title'   => $new_title,
        'post_content' => $clean_content,
        'post_excerpt' => $clean_excerpt,
    ));
    update_post_meta(2075, 'rank_math_title', 'SSC JSA / LDC Grade LDCE 2025 Result Jaari - OmniHub Daily');
    echo "FIXED_2075: OK title={$new_title}\n";
} else {
    echo "SKIP_2075: post missing or unexpected title\n";
}

// 2. Fix #2071 IGIMS Surgical Gastroenterology (PDF 179731590963.pdf — Interview was 31/12/2026 -> EXPIRED!).
$p2071 = get_post(2071);
if ($p2071 && stripos($p2071->post_title, 'IGIMS') !== false) {
    $pdf = 'https://www.igims.org/resources/uploads/TenderManagement/179731590963.pdf';
    $site = 'https://www.igims.org';
    $title2071 = 'IGIMS Patna Senior Resident (Surgical Gastroenterology) Walk-in Interview 31/12/2026';

    $html2071 = <<<HTML
<article class="omnihub-govjob-notification" data-source-id="IN-BIHAR-IGIMS">
<div class="omnihub-verified-box omnihub-verified-box--closed" style="box-sizing:border-box;max-width:100%;margin:0 0 16px;padding:12px 14px;border-radius:8px;font-size:15px;line-height:1.5;border:2px solid #b45309;background:#fffbeb;color:#1f2328;">
<p style="margin:0 0 8px;font-weight:700;color:#b45309;">&#9201; Archived Official Record (Interview Date Passed)</p>
<p style="margin:0 0 4px;"><strong>Source:</strong> Indira Gandhi Institute of Medical Sciences (IGIMS), Patna — Dept. of Surgical Gastroenterology</p>
<p style="margin:0 0 4px;"><strong>Official website:</strong> <a href="{$site}" target="_blank" rel="noopener noreferrer" style="color:#0a58ca;">igims.org</a></p>
<p style="margin:0 0 4px;"><strong>Last verified:</strong> 02 Jan 2027 (IST)</p>
</div>

<p class="omnihub-lead"><strong>IGIMS Patna (Department of Surgical Gastroenterology)</strong> ne <strong>31/12/2026</strong> ko <strong>Senior Resident</strong> ke <strong>3 posts</strong> (89 days Ad-hoc) ke liye walk-in interview aayojit kiya tha. <strong>Interview date nikal chuki hai</strong> — yeh page students ke reference ke liye archived official record hai.</p>

<h2>Walk-in Interview – Key Details</h2>
<table class="omnihub-overview-table"><tbody>
<tr><th>Organization</th><td>Indira Gandhi Institute of Medical Sciences (IGIMS), Patna (Dept. of Surgical Gastroenterology)</td></tr>
<tr><th>Post &amp; Department</th><td>Senior Resident — Surgical Gastroenterology (Ad-hoc basis, 89 days)</td></tr>
<tr><th>Update Type</th><td>Walk-In Interview (Offline)</td></tr>
<tr><th>Interview Date</th><td><strong>31/12/2026</strong></td></tr>
<tr><th>Reporting Time</th><td><strong>Up to 2:00 PM</strong> (Document verification same day, interview se pehle)</td></tr>
<tr><th>Venue</th><td><strong>HOD, Surgical Gastroenterology Chamber, IGIMS, Patna-800014 (Bihar)</strong></td></tr>
<tr><th>Total Vacancies</th><td><strong>3 Posts</strong> (EBC: 1, UR: 1, SC Backlog: 1)</td></tr>
<tr><th>Pay Scale</th><td>Rs. 67,700/- + NPA + usual admissible allowances (non-practicing, no TA/DA)</td></tr>
<tr><th>Last Date</th><td>Interview 31/12/2026 ko sampann (Closed / Expired)</td></tr>
</tbody></table>

<h2>Eligibility Criteria &amp; Fee (Archived PDF se)</h2>
<ul>
<li><strong>Essential Qualification:</strong> MS / DNB in General Surgery (MCI recognized PG qualification; Central/State Medical Council registration mandatory)</li>
<li><strong>Age Limit:</strong> Up to 45 Years as on 31/12/2026 (Relaxation: SC/ST — 5 yrs, EBC/BC — 3 yrs, Female — 3 yrs as per Bihar Govt. rule)</li>
<li><strong>Application Fee (DD):</strong> Non-refundable Demand Draft in favour of <strong>&ldquo;The Director, IGIMS, Patna&rdquo;</strong> — UR/EWS/BC/EBC: <strong>&#8377;1,000/-</strong> | SC/ST: <strong>&#8377;250/-</strong></li>
</ul>

<h2>Selection Process &amp; Marking Scheme (100 Marks)</h2>
<p>Selection <strong>Bio-data + Walk-In Interview + Document Verification</strong> ke aadhar par tha. Minimum qualifying criteria: <strong>UR 50th percentile, BC/EBC/EWS 45th percentile, SC/ST 40th percentile.</strong></p>

<h2>FAQ</h2>
<p><strong>Q. Kya IGIMS Surgical Gastroenterology Senior Resident interview abhi open hai?</strong><br />Ans. Nahi. Interview date <strong>31/12/2026 (2:00 PM)</strong> nikal chuki hai. Yeh archived official record hai.</p>
<p><strong>Q. Kul kitne posts the?</strong><br />Ans. Kul 3 posts (EBC: 1, UR: 1, SC Backlog: 1) — 89 days ke ad-hoc Senior Residency programme ke liye.</p>
<p><strong>Q. Is post ki salary aur qualification kya thi?</strong><br />Ans. Rs. 67,700/- + NPA + allowances. Qualification: MS/DNB in General Surgery aur Medical Council registration.</p>
<p><strong>Q. Official website kya hai?</strong><br />Ans. <a href="{$site}" target="_blank" rel="noopener noreferrer">https://www.igims.org</a></p>

<details class="omnihub-accordion"><summary><strong>Source Verification (Official PDF se)</strong></summary>
<table class="omnihub-evidence-table"><thead><tr><th>Detail</th><th>Value</th><th>PDF Page</th></tr></thead><tbody>
<tr><td>Dept., Date, Time &amp; Venue</td><td>Surgical Gastroenterology — 31/12/2026, 2:00 PM, HOD Chamber, IGIMS Patna-14</td><td><a href="{$pdf}#page=1" target="_blank" rel="noopener">Page 1</a></td></tr>
<tr><td>Vacancies &amp; Pay Scale</td><td>3 Posts (EBC-1, UR-1, SC Backlog-1) | Rs. 67,700/- + NPA</td><td><a href="{$pdf}#page=1" target="_blank" rel="noopener">Page 1</a></td></tr>
<tr><td>Qualification &amp; Age</td><td>MS/DNB General Surgery | Up to 45 Years as on 31/12/2026</td><td><a href="{$pdf}#page=1" target="_blank" rel="noopener">Page 1</a></td></tr>
<tr><td>DD Fee &amp; General Instructions</td><td>DD Rs. 1000/- (UR/EWS/BC/EBC), Rs. 250/- (SC/ST) to Director, IGIMS, Patna</td><td><a href="{$pdf}#page=3" target="_blank" rel="noopener">Page 3</a></td></tr>
<tr><td>Application Proforma</td><td>Prescribed Senior Resident Proforma Form</td><td><a href="{$pdf}#page=5" target="_blank" rel="noopener">Page 5</a></td></tr>
</tbody></table>
</details>

<h2>Related Links</h2>
<ul class="omnihub-internal-links">
<li><a href="https://omnihubdaily.com/igims-patna-senior-resident-walk-in-interview-jan-2027/">IGIMS Patna Gynecological Oncology (OPEN — 12 Jan 2027)</a></li>
<li><a href="https://omnihubdaily.com/category/bihar-jobs/">Bihar Govt Jobs</a></li>
<li><a href="https://omnihubdaily.com/age-calculator/">Age Calculator</a></li>
</ul>

<h2>Official Links</h2>
<table class="omnihub-links-table"><tbody>
<tr><th>Archived Notification PDF</th><td><a class="omnihub-pdf-archived" href="{$pdf}" target="_blank" rel="noopener noreferrer">View Archived Notice (Closed)</a></td></tr>
<tr><th>Official Website</th><td><a href="{$site}" target="_blank" rel="noopener noreferrer">www.igims.org</a></td></tr>
</tbody></table>

<p class="omnihub-corrections" style="margin:20px 0 0;padding-top:10px;border-top:1px solid #d0d7de;font-size:14px;color:#57606a;">Galti dikhe? <a href="https://omnihubdaily.com/corrections" target="_blank" rel="noopener">Humein batayein</a></p>
</article>
<script type="application/ld+json">{"@context":"https://schema.org/","@type":"Organization","@id":"https://omnihubdaily.com/#organization","name":"OmniHub Daily","url":"https://omnihubdaily.com"}</script>
HTML;

    wp_update_post(array(
        'ID'           => 2071,
        'post_title'   => $title2071,
        'post_content' => $html2071,
        'post_excerpt' => 'IGIMS Patna Surgical Gastroenterology Senior Resident Walk-in Interview (3 Posts, Rs. 67,700 + NPA) was held on 31 Dec 2026. Archived official record.',
    ));
    update_post_meta(2071, 'rank_math_title', $title2071 . ' (Expired) - OmniHub Daily');
    update_post_meta(2071, 'rank_math_description', 'IGIMS Patna Senior Resident Surgical Gastroenterology Walk-in Interview 31 Dec 2026 (3 Posts, Rs. 67,700 + NPA) — Archived official record.');
    echo "FIXED_2071: OK title={$title2071}\n";
} else {
    echo "SKIP_2071: post missing or unexpected title\n";
}

wp_cache_flush();
echo "FIX_LIVE_2071_2075: OK\n";
