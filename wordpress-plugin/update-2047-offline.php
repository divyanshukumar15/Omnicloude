<?php
/**
 * Updates live IGIMS Patna Senior Resident Walk-In Interview post (#2047)
 * with strictly grounded offline/walk-in details read directly from the
 * official PDF (Letter No. SCI/IGIMS/GO/116/2026, dated 24/12/2026).
 *
 * Run via: wp eval-file update-2047-offline.php
 */

$pid = 2047;
$p = get_post($pid);
if (!$p) {
    fwrite(STDERR, "ERROR: Post {$pid} not found\n");
    exit(1);
}
if ($p->post_status !== 'publish') {
    fwrite(STDERR, "GUARD_FAIL: Post {$pid} is {$p->post_status}, expected publish\n");
    exit(1);
}
if (stripos($p->post_title, 'IGIMS') === false || stripos($p->post_title, 'Senior Resident') === false) {
    fwrite(STDERR, "GUARD_FAIL: Unexpected title: {$p->post_title}\n");
    exit(1);
}

$pdf = 'https://www.igims.org/resources/uploads/TenderManagement/179854012592.pdf';
$site = 'https://www.igims.org';

$content = <<<HTML
<article class="omnihub-govjob-notification" data-recruitment-id="rec-6e8bfbd40d1745c08428213d">
<div class="omnihub-verified-box" style="box-sizing:border-box;max-width:100%;margin:0 0 16px;padding:12px 14px;border-radius:8px;font-size:15px;line-height:1.5;overflow-wrap:anywhere;word-break:break-word;border:2px solid #1a7f37;background:#f0fff4;color:#1f2328;">
<p style="margin:0 0 8px;font-weight:700;color:#1a7f37;">&#10004; Official source se verified <span style="font-weight:400;">(Verified from official source)</span></p>
<p style="margin:0 0 4px;"><strong>Source:</strong> Indira Gandhi Institute of Medical Sciences (IGIMS), Patna — Letter No. SCI/IGIMS/GO/116/2026</p>
<p style="margin:0 0 4px;"><strong>Official website:</strong> <a href="{$site}" target="_blank" rel="noopener noreferrer" style="color:#0a58ca;">igims.org</a></p>
<p style="margin:0 0 4px;"><strong>Last verified:</strong> 02 Jan 2027 (IST)</p>
<p style="margin:10px 0 0;"><a href="{$pdf}" target="_blank" rel="noopener noreferrer" style="display:inline-block;max-width:100%;box-sizing:border-box;padding:9px 16px;border-radius:6px;background:#1a7f37;color:#ffffff;font-weight:600;text-decoration:none;text-align:center;">Official Notification PDF Dekhein</a></p>
</div>

<p class="omnihub-lead"><strong>IGIMS Patna (State Cancer Institute)</strong> ne <strong>12/01/2027</strong> ko <strong>Senior Resident (Gynecological Oncology)</strong> ke <strong>2 posts</strong> (Ad-hoc, 89 days) ke liye <strong>walk-in interview</strong> ki official soochna jari ki hai. Is bharti mein <strong>koi online form nahi hai</strong> — neeche PDF se nikali gayi seedhi details (venue, reporting time, Demand Draft, documents checklist aur aasaan process) di gayi hain.</p>

<h2>Walk-in Interview – Key Details</h2>
<table class="omnihub-overview-table"><tbody>
<tr><th>Organization</th><td>Indira Gandhi Institute of Medical Sciences (IGIMS), Patna (State Cancer Institute)</td></tr>
<tr><th>Post &amp; Department</th><td>Senior Resident — Gynecological Oncology (Ad-hoc basis, 89 days)</td></tr>
<tr><th>Letter No. / Date</th><td>SCI/IGIMS/GO/116/2026 (Dated 24/12/2026)</td></tr>
<tr><th>Update Type</th><td>Walk-In Interview (Offline)</td></tr>
<tr><th>Interview Date</th><td><strong>12/01/2027</strong></td></tr>
<tr><th>Reporting Time</th><td><strong>Up to 10:00 AM</strong> (Document verification same day, interview se pehle)</td></tr>
<tr><th>Total Vacancies</th><td><strong>2 Posts</strong> (EBC: 01, SC: 01)</td></tr>
<tr><th>Pay Scale</th><td>As per Institute rule (Pay + NPA + admissible allowances; non-practicing, no TA/DA)</td></tr>
<tr><th>Last Date</th><td>Online form nahi; seedha walk-in interview (12/01/2027)</td></tr>
</tbody></table>

<h2>Walk-In Venue, Fee &amp; Documents Guide (PDF se)</h2>
<table class="omnihub-overview-table"><tbody>
<tr><th>Submission Mode</th><td>Walk-In Interview (Offline — form aur documents saath le jaayein)</td></tr>
<tr><th>Kahan Jaana Hai (Venue)</th><td><strong>Chamber of HOD, Gynecological Oncology, State Cancer Institute, IGIMS, Sheikhpura, Patna-800014 (Bihar)</strong></td></tr>
<tr><th>Reporting Time</th><td><strong>12/01/2027, subah 10:00 AM tak</strong></td></tr>
<tr><th>Application Fee / DD</th><td>Non-refundable <strong>Demand Draft (DD)</strong> in favour of <strong>&ldquo;Director, IGIMS, Patna&rdquo;</strong> — UR/EWS/BC: <strong>&#8377;1,000/-</strong> | SC/ST/EBC: <strong>&#8377;250/-</strong></td></tr>
</tbody></table>

<h3>Zaroori Documents Checklist (Original + Photocopy)</h3>
<ul class="omnihub-doc-checklist">
<li><strong>Bhara hua Application Form (Proforma)</strong> — Official PDF ke <strong>Page 4</strong> wala form print karke bharein aur recent passport-size photograph chipkayein.</li>
<li><strong>Original Demand Draft (DD)</strong> — UR/EWS/BC: &#8377;1,000/-, SC/ST/EBC: &#8377;250/-, payable to <em>Director, IGIMS, Patna</em> (DD details Proforma ke point 14 mein bharein).</li>
<li><strong>Age / Date of Birth Proof</strong> (Original + Photocopy).</li>
<li><strong>All Educational Certificates &amp; Marksheets (MBBS se lekar)</strong> — MS/MD/DNB Obs. Gynecology ya DrNB/M.Ch Gynecological Oncology aur attempt details (Original + Photocopy).</li>
<li><strong>NMC / State Medical Council Registration Certificate</strong> (Registration number aur date sahit).</li>
<li><strong>Teaching / Work Experience &amp; Special Training Certificates</strong> (agar MD/DNB ke baad prapt ho).</li>
<li><strong>Publications Reprints / Presentation Certificates</strong> (agar research/poster marks claim kar rahe hon).</li>
<li><strong>Caste Certificate &amp; Non-Creamy Layer / EWS Certificate</strong> — Circle Officer dwara jari (SC/ST ke liye Caste; EBC/BC ke liye Caste + Creamy Layer exemption; EWS ke liye EWS certificate).</li>
<li><strong>Bihar Domicile Certificate</strong> — Reservation labh sirf Bihar State domicile candidates ke liye hai.</li>
<li><strong>NOC (No Objection Certificate)</strong> — agar kahin Govt/Semi-Govt/any sanstha mein employed hain. Employed nahi hone par likhit declaration dena hoga ki aap kahin employed nahi hain aur koi course nahi kar rahe.</li>
</ul>

<h3>Form Fill aur Interview dene ka Aasaan Tareeka</h3>
<ol>
<li><a href="{$pdf}" target="_blank" rel="noopener noreferrer">Official Notification PDF</a> download karein aur <strong>Page 4 par diya gaya Proforma Form</strong> print karein.</li>
<li>Bank se <strong>Demand Draft (DD)</strong> banwayein: <strong>&ldquo;Director, IGIMS, Patna&rdquo;</strong> ke naam se (UR/EWS/BC: &#8377;1,000 | SC/ST/EBC: &#8377;250).</li>
<li>Proforma form poora bharein, photo chipkayein, DD details (point 14) likhein aur upar diye gaye sabhi documents ki <strong>photocopy attach karein</strong>.</li>
<li><strong>12/01/2027 ko subah 10:00 AM tak</strong> seedha <em>Chamber of HOD, Gynecological Oncology, State Cancer Institute, IGIMS, Sheikhpura, Patna-14</em> par sabhi <strong>original documents</strong> aur DD lekar report karein.</li>
</ol>

<h2>Category-Wise Vacancy Details</h2>
<table class="omnihub-vacancy-table"><thead><tr><th>Category</th><th>Vacancies</th></tr></thead><tbody>
<tr><td><strong>EBC</strong></td><td>1</td></tr>
<tr><td><strong>SC</strong></td><td>1</td></tr>
</tbody></table>

<h2>Eligibility Criteria &amp; Age Limit</h2>
<ul>
<li><strong>Essential Qualification:</strong> MS/MD/DNB Obs. Gynecology or DrNB/M.Ch Gynecological Oncology</li>
<li><strong>Age Limit:</strong> Up to 45 Years as on 12/01/2027 (Relaxation: SC/ST — 5 yrs, EBC/BC — 3 yrs, Female — 3 yrs as per Bihar Govt. rule)</li>
<li><strong>Application Fee (DD):</strong> UR/EWS/BC: &#8377;1,000/- | SC/ST/EBC: &#8377;250/- (Non-refundable Demand Draft)</li>
</ul>

<h2>Selection Process &amp; Marking Scheme (100 Marks)</h2>
<p>Selection <strong>Bio-data + Walk-In Interview + Document Verification</strong> ke aadhar par hoga. Minimum qualifying criteria: <strong>UR 50th percentile, BC/EBC/EWS 45th percentile, SC/ST 40th percentile.</strong></p>
<table class="omnihub-overview-table"><thead><tr><th>Criteria</th><th>Marks</th></tr></thead><tbody>
<tr><td>MBBS</td><td>10 marks (&minus;2 per failure)</td></tr>
<tr><td>MD / DrNB</td><td>10 marks (&minus;5 per failure)</td></tr>
<tr><td>Additional Qualification</td><td>10 marks</td></tr>
<tr><td>Publication (PubMed / Non-PubMed)</td><td>10 marks (6 + 4)</td></tr>
<tr><td>Poster / Presentation</td><td>10 marks (2 each)</td></tr>
<tr><td>Academic Award</td><td>10 marks (2 each)</td></tr>
<tr><td>Specialized Training</td><td>10 marks</td></tr>
<tr><td>Project (Extra / Intramural)</td><td>10 marks</td></tr>
<tr><td>Subject Knowledge</td><td>20 marks</td></tr>
</tbody></table>

<h2>FAQ</h2>
<p><strong>Q. Is bharti mein online apply karna hai kya?</strong><br />Ans. Nahi, yeh <strong>Offline Walk-In Interview</strong> hai. Official PDF ke Page 4 wala form print karke, DD aur documents ke saath seedha venue par jaana hoga.</p>
<p><strong>Q. Interview kahan aur kitne baje hoga?</strong><br />Ans. <strong>12/01/2027, subah 10:00 AM tak</strong> — Chamber of HOD, Gynecological Oncology, State Cancer Institute, IGIMS, Sheikhpura, Patna-800014 (Bihar).</p>
<p><strong>Q. Demand Draft (DD) kis naam se banwana hai?</strong><br />Ans. <strong>Director, IGIMS, Patna</strong> ke favour mein (UR/EWS/BC: &#8377;1,000/- | SC/ST/EBC: &#8377;250/-).</p>
<p><strong>Q. Kul kitne posts hain aur job kitne din ki hai?</strong><br />Ans. Kul 2 posts hain (EBC: 1, SC: 1). Appointment 89 days ke ad-hoc Senior Residency programme ke liye hai.</p>
<p><strong>Q. Official website kya hai?</strong><br />Ans. <a href="{$site}" target="_blank" rel="noopener noreferrer">https://www.igims.org</a></p>

<details class="omnihub-accordion"><summary><strong>Source Verification (Official PDF se)</strong></summary>
<table class="omnihub-evidence-table"><thead><tr><th>Detail</th><th>Value</th><th>PDF Page</th></tr></thead><tbody>
<tr><td>Letter No., Date &amp; Venue</td><td>SCI/IGIMS/GO/116/2026 (24/12/2026) — Chamber of HOD, Gynecological Oncology, SCI, IGIMS, Patna-14</td><td><a href="{$pdf}#page=1" target="_blank" rel="noopener">Page 1</a></td></tr>
<tr><td>Interview Date &amp; Reporting</td><td>12/01/2027, Up to 10:00 AM (2 posts: EBC-01, SC-01)</td><td><a href="{$pdf}#page=1" target="_blank" rel="noopener">Page 1</a></td></tr>
<tr><td>Essential Qualification &amp; Age</td><td>MS/MD/DNB Obs. Gynecology or DrNB/M.Ch Gynecological Oncology | Age 45 yrs as on 12/01/2027</td><td><a href="{$pdf}#page=1" target="_blank" rel="noopener">Page 1</a></td></tr>
<tr><td>Marking Scheme &amp; DD Fee</td><td>100 Marks Scheme; DD Rs. 1000/- (UR/EWS/BC), Rs. 250/- (SC/ST/EBC) to Director, IGIMS, Patna</td><td><a href="{$pdf}#page=2" target="_blank" rel="noopener">Page 2</a></td></tr>
<tr><td>Application Proforma &amp; Enclosures</td><td>Proforma Form, NMC/SMC Reg., Caste/Domicile/EWS/NOC, DD details</td><td><a href="{$pdf}#page=4" target="_blank" rel="noopener">Page 4</a></td></tr>
</tbody></table>
</details>

<h2>Related Links</h2>
<ul class="omnihub-internal-links">
<li><a href="https://omnihubdaily.com/category/latest-jobs/">Latest Sarkari Jobs</a></li>
<li><a href="https://omnihubdaily.com/category/bihar-jobs/">Bihar Govt Jobs</a></li>
<li><a href="https://omnihubdaily.com/age-calculator/">Age Calculator – apni umar check karein</a></li>
</ul>

<h2>Official Links</h2>
<table class="omnihub-links-table"><tbody>
<tr><th>Official Notification + Form (PDF)</th><td><a href="{$pdf}" target="_blank" rel="noopener noreferrer">Download PDF &amp; Proforma (Page 4)</a></td></tr>
<tr><th>Official Website</th><td><a href="{$site}" target="_blank" rel="noopener noreferrer">www.igims.org</a></td></tr>
</tbody></table>

<p class="omnihub-corrections" style="margin:20px 0 0;padding-top:10px;border-top:1px solid #d0d7de;font-size:14px;color:#57606a;">Galti dikhe? <a href="https://omnihubdaily.com/corrections" target="_blank" rel="noopener">Humein batayein</a></p>
</article>
<script type="application/ld+json">{"@context":"https://schema.org/","@type":"Organization","@id":"https://omnihubdaily.com/#organization","name":"OmniHub Daily","url":"https://omnihubdaily.com"}</script>
HTML;

$res = wp_update_post([
    'ID' => $pid,
    'post_content' => $content,
], true);

if (is_wp_error($res)) {
    fwrite(STDERR, 'UPDATE_ERR: ' . $res->get_error_message() . "\n");
    exit(1);
}

update_post_meta($pid, 'rank_math_description', 'IGIMS Patna Senior Resident Walk-in Interview 2027 (2 Posts, 12 Jan 2027, 10 AM): Venue, Demand Draft fee, documents checklist, proforma form aur official PDF.');
echo "UPDATED_URL=" . get_permalink($pid) . "\n";
echo "UPDATE_2047: OK\n";
