<?php
/**
 * Safe WP-CLI upgrade script for OmniHub Daily v6 Master ("Bharat Command" — Code Snippets #7-#11).
 *
 * - Backs up current snippets #7-#11 to $HOME/.omnihub-snippets-v6-backup-<timestamp>.json first
 * - Fixes http://omnihubdaily.com author user_url -> https://omnihubdaily.com in wp_users
 * - Uses native PHP token_get_all(..., TOKEN_PARSE) (Hostinger disables exec())
 * - Combines best patterns of SarkariResult + FreeJobAlert + FastJobSearchers + Testbook with zero clutter:
 *     * Split Hero Command Mesh + real DB-computed Today on OmniHub KPI card
 *     * Urgent Next Deadline / Latest Highlight strip
 *     * 4 dynamic Spotlight Action Tiles
 *     * Signature 3-col Instant-Scan Board (Desktop) + interactive 3-tab switcher (Mobile)
 *     * Browse by State & Board (honest Monitoring state for empty boards) + Age Calculator CTA
 *     * 3-step How We Verify + collapsible FAQ Accordion + FAQPage JSON-LD
 *     * Native app-style sticky mobile bottom tab bar
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

global $wpdb;
// One-time fix: upgrade author profile URL from http:// to https:// (fixes byline & schema mixed-scheme link)
$fixed_users = $wpdb->query(
    "UPDATE {$wpdb->users} SET user_url = 'https://omnihubdaily.com' WHERE user_url IN ('http://omnihubdaily.com', 'http://omnihubdaily.com/', 'http://www.omnihubdaily.com', 'http://www.omnihubdaily.com/')"
);
echo "AUTHOR_HTTPS_UPDATED=" . ($fixed_users === false ? 'ERR' : (int) $fixed_users) . "\n";

$table = $wpdb->prefix . 'snippets';
$backup_rows = $wpdb->get_results("SELECT id, name, scope, active, code FROM {$table} WHERE id IN (7,8,9,10,11) ORDER BY id ASC", ARRAY_A);
if (empty($backup_rows)) {
    fwrite(STDERR, "ERROR: snippets #7-#11 not found\n");
    exit(1);
}
$home = getenv('HOME') ?: '/tmp';
$backup_file = $home . '/.omnihub-snippets-v6-backup-' . gmdate('Ymd-His') . '.json';
file_put_contents($backup_file, wp_json_encode($backup_rows, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
echo "BACKUP_SAVED={$backup_file} count=" . count($backup_rows) . "\n";

$snippet_7 = <<<'PHP'
add_action('wp_head', function(){ ?>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&family=Inter:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;600;700&display=swap" rel="stylesheet">
<style id="ohd-brand-styles">
:root{--oh-navy:#071936;--oh-navy-mid:#0C2B5E;--oh-navy-deep:#040F22;--oh-royal:#1D4ED8;--oh-orange:#FF5A1F;--oh-green:#059669;--oh-violet:#6D28D9;--oh-red:#DC2626;--oh-bg:#F1F5F9;--oh-text:#0F172A;--oh-muted:#64748B;--oh-line:#E2E8F0}
body{font-family:'Inter','Noto Sans Devanagari',system-ui,sans-serif;background:var(--oh-bg)!important;color:var(--oh-text)}
h1,h2,h3,h4,.site-title{font-family:'Plus Jakarta Sans','Inter','Noto Sans Devanagari',sans-serif}
#masthead,.site-header-row-container-inner{background:#FFFFFF!important}
#masthead{position:sticky;top:0;z-index:900;box-shadow:0 2px 16px rgba(7,25,54,.06)}
#masthead::before{content:"";display:block;height:3px;width:100%;background:linear-gradient(90deg,#FF5A1F 0%,#FF5A1F 34%,#FFFFFF 34%,#FFFFFF 67%,#10B981 67%,#10B981 100%)}
.site-header-main-section-left .site-title{color:var(--oh-navy)!important;font-weight:800;font-size:20px;letter-spacing:-.4px}
.custom-logo-link img,.site-branding img.custom-logo,.site-logo img{max-height:42px!important;width:auto!important;height:auto!important;object-fit:contain}
.main-navigation .primary-menu-container>ul>li.menu-item>a{font-weight:700;color:#334155;padding-left:.7em!important;padding-right:.7em!important;font-size:14px;border-radius:8px;transition:all .15s}
.main-navigation .primary-menu-container>ul>li.menu-item>a:hover,.main-navigation .current-menu-item>a{color:var(--oh-navy)!important;background:#EFF6FF}
.site-header-main-section-right .main-navigation ul{flex-wrap:nowrap}
.site-footer{background:linear-gradient(180deg,#071936,#040F22)!important;color:#CBD5E1!important;margin-top:36px}
.site-footer .site-info{font-size:0!important}
</style>
<?php });
PHP;

$snippet_8 = <<<'PHP'
add_action('wp_head', function(){ if(!is_singular('post')) return; ?>
<style id="ohd-post-design">
body.single-post,body.single-post .site,body.single-post .content-bg{background:#F1F5F9!important}
.single-post .content-container.site-container{max-width:900px!important}
.single-post .entry-content-wrap{background:#FFFFFF;border-radius:18px;padding:28px 30px!important;box-shadow:0 8px 30px rgba(7,25,54,.06);border:1px solid #E2E8F0}
.single-post h1.entry-title{font-family:'Plus Jakarta Sans','Inter','Noto Sans Devanagari',sans-serif;font-size:clamp(22px,4vw,30px)!important;line-height:1.22;letter-spacing:-.5px;color:#071936!important;margin:6px 0 16px!important}
.omnihub-govjob-notification{font-size:15.5px;line-height:1.7;color:#1E293B}
.omnihub-govjob-notification .omnihub-lead{font-size:16px;color:#334155;background:none!important;border:0!important;border-left:3px solid #1D4ED8!important;border-radius:0!important;padding:2px 0 2px 14px!important;margin:0 0 22px}
.omnihub-govjob-notification h2{font-family:'Plus Jakarta Sans','Inter','Noto Sans Devanagari',sans-serif;font-size:18.5px!important;font-weight:800!important;color:#071936!important;margin:28px 0 12px!important;padding:0 0 8px!important;border:0!important;border-bottom:2px solid #E2E8F0!important;display:flex;align-items:center;gap:8px}
.omnihub-govjob-notification h2::before{content:"";width:4px;height:18px;border-radius:2px;background:#FF5A1F;display:inline-block}
.omnihub-govjob-notification table{width:100%!important;border-collapse:separate!important;border-spacing:0;border:1px solid #E2E8F0!important;border-radius:12px;overflow:hidden;margin:0 0 18px;background:#FFFFFF;display:table!important}
.omnihub-govjob-notification table th,.omnihub-govjob-notification table td{padding:11px 14px!important;border:0!important;border-bottom:1px solid #F1F5F9!important;text-align:left;vertical-align:top;overflow-wrap:anywhere}
.omnihub-govjob-notification thead th{background:#071936!important;color:#FFFFFF!important;font-size:13px;text-transform:uppercase;letter-spacing:.4px}
.omnihub-govjob-notification tbody th{width:34%;background:#F8FAFC;color:#071936;font-weight:600;font-size:14.5px}
.omnihub-govjob-notification tbody tr:last-child th,.omnihub-govjob-notification tbody tr:last-child td{border-bottom:0!important}
.omnihub-govjob-notification ol{counter-reset:s;list-style:none;padding:0;margin:0 0 16px}
.omnihub-govjob-notification ol>li{counter-increment:s;position:relative;padding:9px 0 9px 40px;border-bottom:1px dashed #E2E8F0;background:none!important;border-radius:0!important}
.omnihub-govjob-notification ol>li:last-child{border-bottom:0}
.omnihub-govjob-notification ol>li::before{content:counter(s);position:absolute;left:0;top:10px;width:26px;height:26px;border-radius:50%;background:#EFF6FF;color:#1D4ED8;font-weight:800;display:flex;align-items:center;justify-content:center;font-size:13px;border:1px solid #BFDBFE}
.omnihub-govjob-notification .omnihub-links-table td a,.omnihub-govjob-notification .omnihub-links-table td a:visited{display:inline-flex;align-items:center;gap:6px;background:#059669;color:#FFFFFF!important;padding:8px 16px;border-radius:8px;font-weight:700;font-size:14px;text-decoration:none}
.omnihub-govjob-notification .omnihub-links-table td a.omnihub-pdf-archived{background:#475569!important}
.omnihub-govjob-notification .omnihub-internal-links{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}
.omnihub-govjob-notification .omnihub-internal-links a{display:inline-block;padding:7px 14px;border-radius:999px;background:#EFF6FF;border:1px solid #BFDBFE;color:#1D4ED8;font-weight:600;text-decoration:none;font-size:13.5px}
.omnihub-govjob-notification .omnihub-internal-links a:hover{background:#1D4ED8;color:#FFFFFF}
.omnihub-govjob-notification .omnihub-evidence-table td:last-child a{font-size:12.5px;background:#EFF6FF;padding:3px 10px;border-radius:999px;text-decoration:none;color:#1D4ED8;font-weight:700}
.omnihub-govjob-notification p:has(>strong:first-child+br){background:none!important;border:0!important;border-bottom:1px solid #F1F5F9!important;border-radius:0!important;padding:10px 0!important;margin:0}
.omnihub-govjob-notification details.omnihub-accordion{margin:16px 0;padding:12px 16px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px}
.omnihub-govjob-notification details.omnihub-accordion[open]{background:#FFFFFF}
.omnihub-govjob-notification details.omnihub-accordion summary{font-weight:700;color:#071936;cursor:pointer}
.ohd-share-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:22px 0;padding:14px 16px;background:#F8FAFC;border-radius:12px;border:1px solid #E2E8F0}
.ohd-share-bar span{font-weight:700;font-size:14px;color:#071936;margin-right:2px}
.ohd-share-btn{display:inline-flex;align-items:center;min-height:38px;padding:0 16px;border-radius:999px;color:#FFFFFF!important;font-weight:700;font-size:13.5px;text-decoration:none!important}
.ohd-share-wa{background:#16A34A}.ohd-share-tg{background:#0284C7}
@media(max-width:640px){.single-post .entry-content-wrap{padding:18px 16px!important;border-radius:14px}.omnihub-govjob-notification tbody th{width:40%}}
</style>
<?php }, 99);
PHP;

$snippet_9 = <<<'PHP'
add_filter('the_content', function($html){
  if (!is_singular('post') || !function_exists('ohd_info') || (strpos($html,'omnihub-govjob-notification')===false && strpos($html,'omnihub-recruitment-post')===false) || strpos($html,'ohd-hero-card')!==false) return $html;
  $pid=get_the_ID(); $i=ohd_info($pid); $r=$i['rows'];
  $tx=function($k) use($r){ return isset($r[$k])?trim(html_entity_decode(wp_strip_all_tags($r[$k]))):''; };
  $bad=function($v){ return $v==='' || preg_match('/nahi|not specified|as per|nahin|spasht roop/i',$v); };
  $pick=function($keys) use($tx,$bad){ $o=array(); foreach($keys as $l=>$ks){ foreach((array)$ks as $k){ $v=$tx($k); if(!$bad($v)){ $o[$l]=$v; break; } } } return $o; };
  $isClosed = in_array($i['cls'], array('red','gray'), true) && in_array($i['type'], array('job','walkin'), true);
  switch($i['type']){
    case 'answer':
      $t=$pick(array('Objection Window'=>'Objection Window','Objection Fee'=>'Objection Fee','Response Sheet'=>'Response Sheet Available','Exam Date'=>'Examination Date'));
      $b1=array('View Answer Key PDF ↗',$i['pdf']);
      $b2=array($i['status']==='Objection Open'?'Raise Objection':'Official Website',$i['status']==='Objection Open'?($i['apply']?:$i['site']):$i['site']);
      break;
    case 'result':
      $t=$pick(array('Qualified'=>'Qualified / Shortlisted','Next Stage'=>'Next Stage','Exam Date'=>'Examination Date','Notice Date'=>'Notice Date'));
      $b1=array('Download Result PDF ↗',$i['pdf']);
      $b2=array('Check on Official Site',$i['apply']?:$i['site']);
      break;
    case 'admit':
      $t=$pick(array('Exam Date'=>'Examination Date','Exam Date(s)'=>'Exam Date(s)','Region'=>'Region'));
      $b1=array('Download Admit Card ↗',$i['apply']?:$i['site']);
      $b2=array('Official Notice PDF',$i['pdf']);
      break;
    case 'walkin':
      $t=$pick(array('Interview Date'=>'Interview Date','Vacancy'=>array('Total Vacancies','Vacancy'),'Reporting'=>'Reporting Time','Salary'=>'Salary / Remuneration','Venue'=>'Venue'));
      $b1=$isClosed ? array('View Archived Notice (Closed)',$i['pdf']) : array('Download Notice PDF ↗',$i['pdf']);
      $b2=array('Official Website',$i['site']);
      break;
    default:
      $t=$pick(array('Total Vacancy'=>array('Total Vacancies','Total Posts','Vacancy'),'Last Date'=>array('Last Date','Last Date to Apply','Application Last Date'),'Qualification'=>'Qualification','Age Limit'=>'Age Limit'));
      if ($isClosed) {
        $b1=array('View Archived Notice (Closed)',$i['pdf']);
        $b2=array('Official Website',$i['site']);
      } elseif ($i['apply']) {
        $b1=array('Apply Online ↗',$i['apply']);
        $b2=array('Official Notification PDF',$i['pdf']);
      } else {
        $b1=array('Official Portal (Apply / Notice) ↗',$i['site']?:$i['pdf']);
        $b2=array('Official Notification PDF',$i['pdf']);
      }
  }
  if ($i['org'] && count($t) < 3) $t = array_merge(array('Organization' => $i['short']), $t);
  if ($i['advt'] && count($t) < 4) $t['Advt / Notice No.'] = $i['advt'];
  $pages=array(); if(preg_match('#omnihub-evidence-table.*?</table>#s',$html,$em) && preg_match_all('#>Page (\d+)<#',$em[0],$pm)) $pages=array_values(array_unique($pm[1])); sort($pages);
  $tiles=''; foreach(array_slice($t,0,4,true) as $l=>$v) $tiles.='<div class="ohd-tile"><span>'.esc_html($l).'</span><b>'.esc_html(mb_strimwidth($v,0,90,'…')).'</b></div>';
  $tilesHtml = $tiles ? '<div class="ohd-tiles">'.$tiles.'</div>' : '';
  $btn=function($b,$cls){ return $b[1]?'<a class="ohd-btn '.$cls.'" href="'.esc_url($b[1]).'" target="_blank" rel="noopener noreferrer">'.esc_html($b[0]).'</a>':''; };
  $note='';
  if($i['cls']==='red') $note='<p class="ohd-warn">'.($i['type']==='walkin'?'&#9201; Interview date nikal chuki hai. Ye archived official record hai.':'&#9201; Last date nikal chuki hai. Ab is bharti me apply nahi ho sakta.').'</p>';
  elseif($i['key'] && $i['days']!==null && $i['days']>=0) $note='<p class="ohd-dl">'.esc_html(ucfirst($i['keylbl'])).': <b>'.esc_html(ohd_fmt($i['key'])).'</b> ('.($i['days']==0?'Aaj last din!':esc_html($i['days']).' din bache').')</p>';
  $officialUrl = $i['pdf'] ?: ($i['apply'] ?: $i['site']);
  $officialHost = $officialUrl ? preg_replace('/^www\./i', '', (string) parse_url($officialUrl, PHP_URL_HOST)) : '';
  $isGovHost = (bool) preg_match('/\.(gov\.in|nic\.in|ac\.in|edu\.in|res\.in)$/i', $officialHost);
  $verifiedDate = '';
  if (preg_match('#Last verified:\s*</strong>\s*([^<]+)#i', $html, $vm)) $verifiedDate = trim(wp_strip_all_tags($vm[1]));
  if (!$verifiedDate) $verifiedDate = get_the_modified_date('d M Y') . ' (IST)';
  $metaLine = ($isClosed ? '&#9201; Archived Official Record' : '&#10003; Verified from Official Source')
    . ($officialHost ? ' &middot; <span class="ohd-host'.($isGovHost?' gov':'').'">'.esc_html($officialHost).'</span>' : '')
    . ($i['org'] ? ' &middot; ' . esc_html($i['org']) : '')
    . ' &middot; Last verified: ' . esc_html($verifiedDate)
    . ($pages ? ' &middot; PDF p.' . esc_html(implode(', ', $pages)) : '');
  $ver='<div class="'.($isClosed?'ohd-vbar ohd-vbar--closed':'ohd-vbar').'">'.$metaLine.'</div>';
  $modeBox='';
  if(!$isClosed && !empty($i['mode'])){
    if($i['mode']==='walkin') $modeBox='<p class="ohd-mode ohd-mode--off"><b>Offline / Walk-In Bharti:</b> Isme online form nahi hai. Neeche PDF se nikali gayi venue, DD aur documents checklist padh kar seedha interview par report karein.</p>';
    elseif($i['mode']==='offline') $modeBox='<p class="ohd-mode ohd-mode--off"><b>Offline Form (By Post / By Hand):</b> Official PDF se form print karke, documents attach karke notice me diye address par bhejein.</p>';
    else $modeBox='<p class="ohd-mode ohd-mode--on"><b>Online Form:</b> Neeche <b>Apply Online</b> button se official registration page kholein, form bharein aur fee/printout save rakhein.</p>';
  }
  $postUrl = get_permalink($pid);
  $postTitle = get_the_title($pid);
  $saveData = esc_attr(wp_json_encode(array(
    'id' => $pid,
    'title' => $postTitle,
    'url' => $postUrl,
    'status' => $i['status'],
    'mode' => $i['mode_label'] ?: $i['label'],
    'deadline' => $i['key'] ? ohd_fmt($i['key']) : '',
    'pdf' => $i['pdf'],
  ), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
  $util = '<div class="ohd-util">'
    . '<button type="button" class="ohd-ubtn ohd-save-btn" data-job="'.$saveData.'">&#9734; Save Job</button>'
    . (($i['key'] && !$isClosed && ($i['days'] === null || $i['days'] >= 0))
      ? '<button type="button" class="ohd-ubtn ohd-cal-btn" data-date="'.esc_attr($i['key']).'" data-title="'.esc_attr($postTitle).'" data-url="'.esc_attr($postUrl).'" data-lbl="'.esc_attr($i['keylbl'] ?: 'Deadline').'">&#128197; Remind Me (.ics)</button>'
      : '')
    . (in_array($i['type'], array('job','walkin'), true) ? '<a class="ohd-ubtn" href="'.esc_url(home_url('/age-calculator/')).'">&#9889; Check Age</a>' : '')
    . '<a class="ohd-ubtn" href="'.esc_url(home_url('/saved-jobs/')).'">Saved List &#8594;</a>'
    . '</div>';
  $hero='<div class="ohd-hero-card'.($isClosed?' ohd-hero-card--closed':'').'"><div class="ohd-badges">'.ohd_badges($i, !$isClosed).'</div>'.$note.$modeBox.$tilesHtml.'<div class="ohd-btns">'.$btn($b1,$isClosed?'ohd-btn-archived':'ohd-btn-main').$btn($b2,'ohd-btn-alt').'</div>'.$util.$ver.'</div>';
  $html=preg_replace('#(<article class="(?:omnihub-govjob-notification|omnihub-recruitment-post)"[^>]*>)#','$1'.str_replace('$','\$',$hero),$html,1);
  $html=preg_replace('#<tr>\s*<th>Official Notice Title</th>\s*<td>.*?</td>\s*</tr>#s','',$html);
  $html=preg_replace('#<td>\s*(Notice me (sankhya )?nahi di gayi|Not specified in (the )?(official )?notice)\s*</td>#i','<td class="ohd-na">Official PDF me spasht nahi diya gaya.</td>',$html);
  $lbl=array('result'=>'Check Result','answer'=>'Answer Key / Response Sheet','admit'=>'Download Admit Card','walkin'=>'','notice'=>'Official Link');
  if(isset($lbl[$i['type']])){ $html=$lbl[$i['type']]===''?preg_replace('#<tr>\s*<th>Apply Online</th>.*?</tr>#s','',$html):str_replace('<th>Apply Online</th>','<th>'.$lbl[$i['type']].'</th>',$html); }
  if($isClosed) {
    $html=preg_replace('#<tr>\s*<th>Apply Online</th>.*?</tr>#s','',$html);
    $html=preg_replace('#<tr>\s*<th>Official Notification PDF</th>\s*<td>\s*<a([^>]*)>[^<]*</a>\s*</td>\s*</tr>#is','<tr><th>Archived Notification PDF</th><td><a class="omnihub-pdf-archived"$1>View Archived Notice (Closed)</a></td></tr>',$html);
  }
  $html=preg_replace('#(<table class="omnihub-links-table">\s*)(<tbody>)#i','$1<thead><tr><th>Link Type</th><th>Action</th></tr></thead>$2',$html,1);
  $shareUrl = rawurlencode($postUrl);
  $shareText = rawurlencode($postTitle . ' — Official Verified Update on OmniHub Daily: ');
  $html .= '<div class="ohd-share-bar"><span>Share:</span>'
    .'<a class="ohd-share-btn ohd-share-wa" href="https://wa.me/?text='.$shareText.$shareUrl.'" target="_blank" rel="noopener noreferrer">WhatsApp</a>'
    .'<a class="ohd-share-btn ohd-share-tg" href="https://t.me/share/url?url='.$shareUrl.'&text='.$shareText.'" target="_blank" rel="noopener noreferrer">Telegram</a>'
    .'<button type="button" class="ohd-share-btn ohd-share-cp" data-copy="'.esc_attr($postUrl).'">Copy Link</button>'
    .'<a class="ohd-share-btn ohd-share-rp" href="'.esc_url(home_url('/corrections/')).'">Report Broken Link</a>'
    .'</div>';
  $html .= '<script>(function(){var K="ohd_saved_jobs_v1";function ld(){try{return JSON.parse(localStorage.getItem(K)||"[]")||[];}catch(e){return[];}}function sv(a){try{localStorage.setItem(K,JSON.stringify(a));}catch(e){}}'
    .'var sb=document.querySelector(".ohd-save-btn");if(sb){var j=JSON.parse(sb.getAttribute("data-job"));function st(){var ok=ld().some(function(x){return String(x.id)===String(j.id);});sb.classList.toggle("is-saved",ok);sb.innerHTML=ok?"&#9733; Saved":"&#9734; Save Job";}st();sb.addEventListener("click",function(){var a=ld(),ok=a.some(function(x){return String(x.id)===String(j.id);});sv(ok?a.filter(function(x){return String(x.id)!==String(j.id);}):[j].concat(a));st();});}'
    .'var cb=document.querySelector(".ohd-cal-btn");if(cb){cb.addEventListener("click",function(){var d=cb.getAttribute("data-date").replace(/-/g,"");var t=cb.getAttribute("data-title").replace(/[,;\\n]/g," ");var u=cb.getAttribute("data-url");var lbl=cb.getAttribute("data-lbl");var dt=new Date(cb.getAttribute("data-date")+"T00:00:00Z");dt.setUTCDate(dt.getUTCDate()+1);var d2=dt.toISOString().slice(0,10).replace(/-/g,"");var ics=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//OmniHub Daily//Deadline Reminder//EN","BEGIN:VEVENT","UID:ohd-"+d+"@omnihubdaily.com","DTSTART;VALUE=DATE:"+d,"DTEND;VALUE=DATE:"+d2,"SUMMARY:"+lbl+": "+t,"DESCRIPTION:Verified link: "+u,"BEGIN:VALARM","TRIGGER:-P1D","ACTION:DISPLAY","DESCRIPTION:Tomorrow: "+t,"END:VALARM","END:VEVENT","END:VCALENDAR"].join("\\r\\n");var bl=new Blob([ics],{type:"text/calendar"});var a=document.createElement("a");a.href=URL.createObjectURL(bl);a.download="omnihub-deadline-"+d+".ics";document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},500);});}'
    .'var cp=document.querySelector(".ohd-share-cp");if(cp){cp.addEventListener("click",function(){var u=cp.getAttribute("data-copy");if(navigator.clipboard){navigator.clipboard.writeText(u).then(function(){cp.textContent="Copied!";setTimeout(function(){cp.textContent="Copy Link";},1800);});}});}'
    .'})();</script>';
  $cand=get_posts(array('post_type'=>'post','post_status'=>'publish','numberposts'=>40,'exclude'=>array($pid)));
  usort($cand,function($a,$b) use($i){ $sa=(ohd_info($a->ID)['short']===$i['short']?2:0)+(ohd_info($a->ID)['type']===$i['type']?1:0); $sb=(ohd_info($b->ID)['short']===$i['short']?2:0)+(ohd_info($b->ID)['type']===$i['type']?1:0); return $sb<=>$sa ?: strcmp($b->post_date,$a->post_date); });
  if($cand){ $li=''; foreach(array_slice($cand,0,5) as $p){ $pi=ohd_info($p->ID); $li.='<li><a href="'.esc_url(get_permalink($p)).'"><span class="ohb ohb-type">'.esc_html($pi['label']).'</span><span class="ohd-rt">'.esc_html(get_the_title($p)).'</span></a></li>'; }
    $html.='<div class="ohd-latest"><h3>Related Updates</h3><ul>'.$li.'</ul></div>'; }
  $sb=$b1[1]?$b1:$b2; if($sb[1] && !$isClosed) $html.='<div class="ohd-sticky"><span>'.esc_html($i['status']).'</span><a href="'.esc_url($sb[1]).'" target="_blank" rel="noopener noreferrer">'.esc_html($sb[0]).'</a></div>';
  return $html;
}, 20);
add_action('wp_head', function(){ if(!is_singular('post')) return; ?>
<style id="ohd-hero-css">
.ohd-hero-card{background:linear-gradient(180deg,#F8FAFC,#FFFFFF);border:1px solid #CBD5E1;border-top:4px solid #0B2D6B;border-radius:16px;padding:18px;margin:0 0 24px;box-shadow:0 8px 24px rgba(6,26,64,.06)}
.ohd-hero-card--closed{border-top-color:#B45309;background:#FFFDF5}
.ohd-dl{margin:8px 0 0;font-size:15.5px;color:#0F172A}.ohd-dl b{color:#F97316}
.ohd-warn{margin:8px 0 0;background:#FFFBEB;color:#92400E;border:1px solid #FCD34D;border-radius:10px;padding:10px 12px;font-weight:600;font-size:14.5px}
.ohd-mode{margin:10px 0 0;border-radius:10px;padding:9px 12px;font-size:13.5px;line-height:1.45;border:1px solid #BFDBFE;background:#EFF6FF;color:#1E3A8A}
.ohd-mode--off{border-color:#FCD34D;background:#FFFBEB;color:#78350F}
.ohd-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px;margin:14px 0}
.ohd-tile{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;padding:12px 14px;min-width:0}
.ohd-tile span{display:block;font-size:11.5px;color:#64748B;font-weight:700;text-transform:uppercase;letter-spacing:.35px}
.ohd-tile b{display:block;font-size:15.5px;color:#0B2D6B;margin-top:4px;overflow-wrap:anywhere;line-height:1.3}
.ohd-btns{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:14px 0 10px}
.ohd-btn{display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:10px;font-weight:700;font-size:15.5px;text-decoration:none!important;padding:0 16px;text-align:center;transition:transform .12s}
.ohd-btn:hover{transform:translateY(-1px)}
.ohd-btn-main{background:#059669;color:#FFFFFF!important;box-shadow:0 4px 14px rgba(5,150,105,.25)}
.ohd-btn-archived{background:#475569;color:#FFFFFF!important}
.ohd-btn-alt{background:#FFFFFF;color:#0B2D6B!important;border:1.5px solid #0B2D6B}
.ohd-util{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px}
.ohd-ubtn{display:inline-flex;align-items:center;gap:5px;padding:7px 12px;border-radius:999px;background:#F1F5F9;border:1px solid #CBD5E1;color:#071936!important;font-size:12.5px;font-weight:700;text-decoration:none!important;cursor:pointer;line-height:1}
.ohd-ubtn:hover{background:#E2E8F0}
.ohd-ubtn.is-saved{background:#FEF3C7;border-color:#F59E0B;color:#92400E!important}
.ohd-host{background:#FFFFFF;border:1px solid #A7F3D0;padding:1px 7px;border-radius:999px;font-size:12px;color:#065F46}
.ohd-host.gov{background:#065F46;color:#FFFFFF;border-color:#065F46}
.ohd-vbar{background:#ECFDF5;color:#065F46;border:1px solid #A7F3D0;border-radius:10px;padding:9px 12px;font-size:13px;font-weight:600;line-height:1.45}
.ohd-vbar--closed{background:#FFFBEB;color:#92400E;border-color:#FCD34D}
.ohd-share-cp{background:#071936;border:0;cursor:pointer}.ohd-share-rp{background:#475569;font-size:12.5px}
.omnihub-govjob-notification .omnihub-verified-box,.omnihub-govjob-notification .omnihub-quick-dates,.omnihub-govjob-notification .omnihub-applications-closed{display:none!important}
.single-post #comments,.single-post .comments-area,.single-post .article-post-thumbnail,.single-post .entry-related,.single-post .yarpp,.single-post .yarpp-related{display:none!important}
.ohd-na{color:#64748B;font-style:italic}
.ohd-latest{margin:24px 0 6px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden}
.ohd-latest h3{margin:0!important;padding:12px 16px;border-bottom:1px solid #E2E8F0;color:#0B2D6B!important;font-size:16.5px;font-weight:800;background:#F8FAFC}
.ohd-latest ul{list-style:none;margin:0;padding:0}.ohd-latest li{border-bottom:1px solid #F1F5F9;margin:0}.ohd-latest li:last-child{border:0}
.ohd-latest a{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:10px;padding:12px 16px;color:#0F172A!important;text-decoration:none!important;font-weight:600;line-height:1.4;font-size:14.5px}
.ohd-latest a:hover{background:#F8FAFC;color:#1D4ED8!important}
.ohd-latest .ohb{margin:0!important;white-space:nowrap}
.ohd-sticky{display:none}
@media(max-width:640px){.ohd-btns{grid-template-columns:1fr}.ohd-sticky{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:999;background:#FFFFFF;border-top:1px solid #CBD5E1;padding:8px 14px;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 -4px 18px rgba(15,23,42,.1)}
.ohd-sticky span{font-weight:700;color:#071936;font-size:13.5px}.ohd-sticky a{min-height:42px;display:flex;align-items:center;background:#059669;color:#FFFFFF!important;font-weight:700;padding:0 16px;border-radius:10px;text-decoration:none!important;font-size:14px}
body.single-post{padding-bottom:68px}}
</style>
<?php }, 100);
PHP;

$snippet_10 = <<<'PHP'
add_shortcode('ohd_home', function(){
  if(!function_exists('ohd_info')) return '';
  $all=get_posts(array('post_type'=>'post','numberposts'=>60,'post_status'=>'publish'));
  $by=array('job'=>array(),'walkin'=>array(),'result'=>array(),'answer'=>array(),'admit'=>array(),'notice'=>array()); $active=array();
  foreach($all as $p){ $i=ohd_info($p->ID); $by[$i['type']][]=$p; if($i['active']) $active[]=$p; }
  usort($active,function($a,$b){ return strcmp(ohd_info($a->ID)['key'],ohd_info($b->ID)['key']); });
  $cl=function($s){ $t=get_category_by_slug($s); return $t?get_category_link($t):''; };
  $agePg=get_page_by_path('age-calculator');
  $edPg=get_page_by_path('editorial-policy');
  $corPg=get_page_by_path('corrections');

  $row=function($p,$showDate=true){
    $i=ohd_info($p->ID); $u=esc_url(get_permalink($p));
    $sub = esc_html($i['short']) . ($showDate ? ' &middot; ' . esc_html(get_the_date('d M Y',$p)) : '');
    if (in_array($i['type'],array('job','walkin'),true) && $i['key']) $sub = esc_html($i['keylbl']) . ': <b>'.esc_html(ohd_fmt($i['key'])).'</b>';
    $badgeBg = ($i['cls']==='green') ? '#ECFDF5' : (($i['cls']==='orange') ? '#FFF7ED' : (($i['cls']==='red') ? '#FEE2E2' : (($i['cls']==='gray') ? '#F1F5F9' : '#EFF6FF')));
    $badgeInk = ($i['cls']==='green') ? '#047857' : (($i['cls']==='orange') ? '#C2410C' : (($i['cls']==='red') ? '#991B1B' : (($i['cls']==='gray') ? '#475569' : '#1D4ED8')));
    $dmode = !empty($i['mode']) ? ($i['mode']==='online'?'online':'offline') : $i['type'];
    return '<a class="oh6-row" data-type="'.esc_attr($i['type']).'" data-mode="'.esc_attr($dmode).'" href="'.$u.'"><span class="oh6-rt"><b>'.esc_html(get_the_title($p)).'</b><small><em style="background:'.$badgeBg.';color:'.$badgeInk.'">'.esc_html($i['status']).'</em> '.$sub.'</small></span><span class="oh6-arr">&rsaquo;</span></a>';
  };

  $all_latest = array_slice($all, 0, 4);
  $exp = array_values(array_filter(array_merge($by['walkin'],$by['job']),function($p){ return in_array(ohd_info($p->ID)['cls'],array('red','yellow')); }));

  $o='<div class="ohd6">';

  // 1. Split Hero Command Mesh + Real DB-Computed Live KPI Card
  $o.='<section class="oh6-hero"><div class="oh6-hl">';
  $o.='<div class="oh6-pill"><i class="oh6-pulse"></i> Sabse Pehle, Official PDF Verified &middot; Zero Ads &amp; Popups</div>';
  $o.='<h1>Sarkari Naukri, Result &amp; Answer Key &mdash; <span>Zero Clutter.</span></h1>';
  $o.='<p class="oh6-sub">Direct .gov.in &amp; .nic.in notification PDFs se verify kiye gaye updates &mdash; exact dates, honest closed tags, PDF checklist aur zero clickbait.</p>';
  $o.='<form role="search" action="'.esc_url(home_url('/')).'" class="oh6-search"><input name="s" aria-label="Search" placeholder="Search SSC, Bihar, Result..."><button type="submit">Search</button></form>';
  $chips=array(array('Latest Jobs','latest-jobs'),array('Result','result'),array('Answer Key','answer-key'),array('Bihar Jobs','bihar-jobs'),array('SSC','staff-selection-commission'));
  $o.='<div class="oh6-chips">';
  foreach($chips as $c){ $t=get_category_by_slug($c[1]); if($t) $o.='<a href="'.esc_url(get_category_link($t)).'">'.esc_html($c[0]).' <span>'.(int)$t->count.'</span></a>'; }
  if($agePg) $o.='<a class="oh6-chip-alt" href="'.esc_url(get_permalink($agePg)).'">&#9889; Age Calc</a>';
  $o.='<a class="oh6-chip-alt" href="'.esc_url(home_url('/photo-resizer/')).'">&#128247; Photo Resizer</a>';
  $o.='<a href="'.esc_url(home_url('/saved-jobs/')).'" id="oh6-saved-chip">&#9733; Saved <span id="oh6-saved-cnt">0</span></a>';
  $o.='</div></div>';
  // Live KPI Box (100% real counts!)
  $o.='<aside class="oh6-kpi"><div class="oh6-kh"><span>TODAY ON OMNIHUB</span><b>&#9679; Verified</b></div><div class="oh6-kg">'
    .'<div><strong style="color:#34D399">'.count($active).'</strong><small>Active Jobs</small></div>'
    .'<div><strong style="color:#60A5FA">'.count($by['result']).'</strong><small>Results Out</small></div>'
    .'<div><strong style="color:#C4B5FD">'.count($by['answer']).'</strong><small>Answer Keys</small></div>'
    .'<div><strong style="color:#FDBA74">100%</strong><small>PDF Checked</small></div>'
    .'</div></aside></section>';

  // 2. Urgent Next Deadline / Latest Highlight Strip (Real data, never fake!)
  if (!empty($active)) {
    $np = $active[0]; $ni = ohd_info($np->ID);
    $dTag = ($ni['days'] !== null && $ni['days'] >= 0) ? (($ni['days'] === 0 ? 'LAST DAY' : $ni['days'].' DAYS LEFT')) : 'ACTIVE';
    $o.='<a class="oh6-urgent" href="'.esc_url(get_permalink($np)).'"><div><em>'.esc_html($dTag).'</em><b>Next Deadline:</b> <span>'.esc_html(get_the_title($np)).($ni['key']?' ('.esc_html(ohd_fmt($ni['key'])).')':'').'</span></div><strong>Open &rarr;</strong></a>';
  } elseif (!empty($all_latest)) {
    $np = $all_latest[0]; $ni = ohd_info($np->ID);
    $o.='<a class="oh6-urgent" href="'.esc_url(get_permalink($np)).'"><div><em>LATEST VERIFIED</em><span>'.esc_html(get_the_title($np)).'</span></div><strong>Open &rarr;</strong></a>';
  }

  // 3. 4 Dynamic Spotlight Action Tiles (SarkariResult muscle memory, modernized!)
  if (!empty($all_latest)) {
    $o.='<section class="oh6-spot">';
    foreach ($all_latest as $sp) {
      $si = ohd_info($sp->ID);
      $ac = ($si['type']==='result') ? '#1D4ED8' : (($si['type']==='answer') ? '#6D28D9' : (($si['cls']==='red') ? '#64748B' : '#059669'));
      $bg = ($si['type']==='result') ? '#EFF6FF' : (($si['type']==='answer') ? '#F5F3FF' : (($si['cls']==='red') ? '#F1F5F9' : '#ECFDF5'));
      $o.='<a class="oh6-st" style="border-top-color:'.$ac.'" href="'.esc_url(get_permalink($sp)).'"><em style="background:'.$bg.';color:'.$ac.'">'.esc_html($si['status']).'</em><b>'.esc_html(wp_trim_words(get_the_title($sp), 8, '…')).'</b><small>'.esc_html($si['short']).' &middot; '.esc_html($si['key']?ohd_fmt($si['key']):get_the_date('d M Y',$sp)).'</small></a>';
    }
    $o.='</section>';
  }

  // 4. Signature 3-Column Instant-Scan Board (Desktop) + Instant Filter + Interactive 3-Tab Switcher (Mobile!)
  $o.='<section class="oh6-sec">';
  $o.='<div class="oh6-filter" role="search" aria-label="Quick filter">'
    .'<div class="oh6-fpills">'
    .'<button type="button" class="on" data-f="all">All</button>'
    .'<button type="button" data-f="online">Online Form</button>'
    .'<button type="button" data-f="offline">Offline / Walk-In</button>'
    .'<button type="button" data-f="result">Result</button>'
    .'<button type="button" data-f="answer">Answer Key</button>'
    .'</div>'
    .'<input type="search" id="oh6-qfilter" placeholder="Instant filter (e.g. IGIMS, SSC, Patna)...">'
    .'</div>';
  $o.='<div class="oh6-mtabs" role="tablist">'
    .'<button type="button" class="on" data-t="jobs" style="--tc:#047857">Latest Jobs ('.count($active).')</button>'
    .'<button type="button" data-t="res" style="--tc:#1D4ED8">Result ('.count($by['result']).')</button>'
    .'<button type="button" data-t="key" style="--tc:#6D28D9">Answer Key ('.count($by['answer']).')</button>'
    .'</div>';
  $o.='<div class="oh6-boards">';
  // Col 1: Latest Jobs
  $o.='<div class="oh6-board oh6-b-jobs oh6-mob-show" data-p="jobs"><div class="oh6-bh"><h2>Latest Jobs &amp; Walk-In</h2>'.($cl('latest-jobs')?'<a href="'.esc_url($cl('latest-jobs')).'">View all</a>':'').'</div><div class="oh6-bl">';
  if($active){ foreach(array_slice($active,0,6) as $p) $o.=$row($p,false); }
  else {
    $o.='<div class="oh6-empty-col"><b>Nayi active bhartiyaan verify ho rahi hain</b><p>Sirf official .gov.in PDF verify hone ke baad hi jobs yahan dikhti hain.</p>';
    $o.='<div class="oh6-mon"><span>BPSC</span><span>BSSC</span><span>CSBC</span><span>BTSC</span><span>District Courts</span><span>SSC</span></div>';
    if($cl('bihar-jobs')) $o.='<a href="'.esc_url($cl('bihar-jobs')).'">Bihar Updates Dekhein &rarr;</a>';
    $o.='</div>';
  }
  $o.='</div></div>';
  // Col 2: Result Out
  $o.='<div class="oh6-board oh6-b-res" data-p="res"><div class="oh6-bh"><h2>Result Out</h2>'.($cl('result')?'<a href="'.esc_url($cl('result')).'">View all</a>':'').'</div><div class="oh6-bl">';
  if($by['result']){ foreach(array_slice($by['result'],0,6) as $p) $o.=$row($p); } else $o.='<div class="oh6-empty-col"><p>Abhi naya result update nahi hai.</p></div>';
  $o.='</div></div>';
  // Col 3: Answer Key
  $o.='<div class="oh6-board oh6-b-key" data-p="key"><div class="oh6-bh"><h2>Answer Key</h2>'.($cl('answer-key')?'<a href="'.esc_url($cl('answer-key')).'">View all</a>':'').'</div><div class="oh6-bl">';
  if($by['answer']){ foreach(array_slice($by['answer'],0,6) as $p) $o.=$row($p); } else $o.='<div class="oh6-empty-col"><p>Abhi nayi answer key update nahi hai.</p></div>';
  $o.='</div></div>';
  $o.='</div></section>';

  // 4b. Dedicated Online Forms vs Offline / Walk-In Forms section (crystal clear for applicants!)
  $onlineActive = array_values(array_filter($active, function($p){ return (ohd_info($p->ID)['mode'] ?? '') === 'online'; }));
  $offlineActive = array_values(array_filter($active, function($p){ return in_array(ohd_info($p->ID)['mode'] ?? '', array('offline','walkin'), true); }));
  $o.='<section class="oh6-sec oh6-modes">';
  // Online Forms card
  $o.='<div class="oh6-mcard oh6-m-on"><div class="oh6-mh"><h3>&#127760; Online Forms (Direct Apply)</h3><span>'.count($onlineActive).' Active</span></div><div class="oh6-mb">';
  if($onlineActive){
    foreach(array_slice($onlineActive,0,4) as $p) $o.=$row($p,false);
  } else {
    $o.='<div class="oh6-mnote"><b>Abhi naye Online Forms verify ho rahe hain</b><p>Jaise hi SSC, BPSC, BSSC ya CSBC ka online form verify hoga, seedha <b>Apply Online</b> registration link yahan dikhega.</p></div>';
  }
  $o.='<div class="oh6-mguide"><b>Online Form kaise bharein?</b><ol><li>Post khol kar <b>Apply Online &#8599;</b> dabayein (direct official site).</li><li>Registration karein, details, photo &amp; signature upload karein.</li><li>Fee (agar ho) jama karke final printout save rakhein.</li></ol></div>';
  $o.='</div></div>';
  // Offline & Walk-In Forms card
  $o.='<div class="oh6-mcard oh6-m-off"><div class="oh6-mh"><h3>&#128232; Offline &amp; Walk-In Forms</h3><span>'.count($offlineActive).' Active</span></div><div class="oh6-mb">';
  if($offlineActive){
    foreach(array_slice($offlineActive,0,4) as $p) $o.=$row($p,false);
  } else {
    $o.='<div class="oh6-mnote"><b>Abhi koi active Offline / Walk-In form nahi hai</b><p>Naye district court, hospital walk-in ya postal forms verify hote hi yahan dikhenge.</p></div>';
  }
  $o.='<div class="oh6-mguide"><b>Offline / Walk-In Form kaise bhejein?</b><ol><li>Official PDF download karke form/proforma print karein.</li><li>Self-attested documents, photo &amp; ID proof attach karein.</li><li>Notice ke address par <b>Speed Post / By Hand</b> ya seedha <b>Walk-In venue</b> par jaayein.</li></ol></div>';
  $o.='</div></div>';
  $o.='</section>';

  // 5. Browse by State & Board + Live Age Calculator Tool Card
  $o.='<section class="oh6-sec oh6-split">';
  $o.='<div class="oh6-panel"><h3>Browse by State &amp; Board</h3><div class="oh6-bgrid">';
  $boards = array(
    array('Bihar Jobs','bihar-jobs','#047857','BPSC · Courts'),
    array('SSC Updates','staff-selection-commission','#1D4ED8','CGL · CHSL · GD'),
    array('Result Archive','result','#1D4ED8','Merit Lists'),
    array('Answer Keys','answer-key','#6D28D9','Response Sheets'),
    array('Railway (RRB)','','#64748B','Monitoring'),
    array('BPSC / Police','','#64748B','Monitoring'),
  );
  foreach($boards as $b){
    $t = $b[1] ? get_category_by_slug($b[1]) : null;
    if ($t) {
      $o.='<a class="oh6-bc" href="'.esc_url(get_category_link($t)).'"><b>'.esc_html($b[0]).'</b><small style="color:'.$b[2].'">'.(int)$t->count.' Verified &middot; '.esc_html($b[3]).'</small></a>';
    } else {
      $o.='<div class="oh6-bc oh6-bc-off"><b>'.esc_html($b[0]).'</b><small>'.esc_html($b[3]).'</small></div>';
    }
  }
  $o.='</div>';
  if (!empty($exp)) {
    $o.='<div class="oh6-arch-wrap"><h4>Recent Closed / Archive (Transparent Record)</h4>';
    foreach(array_slice($exp,0,2) as $p){ $i=ohd_info($p->ID); $o.='<a class="oh6-arch" href="'.esc_url(get_permalink($p)).'"><span class="ohb ohb-red">'.esc_html($i['status']).'</span><span>'.esc_html(get_the_title($p)).'</span></a>'; }
    $o.='</div>';
  }
  $o.='</div>';

  $o.='<div class="oh6-tool"><div><em>FREE STUDENT TOOLS &middot; 100% PRIVATE</em><h3>Age Calc + Photo &amp; Sig Resizer</h3><p>Cut-off date par apni exact umar check karein aur SSC/BPSC/RRB form ke liye photo &amp; signature KB resize karein &mdash; bina ads, bina upload, bina login.</p></div>'
    .'<div class="oh6-tbtns">'
    .($agePg?'<a class="oh6-tbtn" href="'.esc_url(get_permalink($agePg)).'">Age Calculator &rarr;</a>':'')
    .'<a class="oh6-tbtn oh6-tbtn-alt" href="'.esc_url(home_url('/photo-resizer/')).'">Photo &amp; Sig Resizer &rarr;</a>'
    .'</div>'
    .'<small class="oh6-next">&#128274; Zero server upload &middot; Saved Jobs Tracker also live</small></div>';
  $o.='</section>';

  // 6. 3-Step Verification Promise + Fake Job Alert Safety Guide + Collapsible SEO FAQ Accordion
  $o.='<section class="oh6-sec oh6-split2">';
  $o.='<div class="oh6-panel"><h3>How OmniHub Daily Verifies Every Post</h3><div class="oh6-steps">'
    .'<div><em>STEP 01</em><b>Official Fetch</b><small>Direct .gov.in aur .nic.in portal se PDF pickup</small></div>'
    .'<div><em>STEP 02</em><b>Strict Quality Gate</b><small>Org, Advt No. ya Date missing ho to auto-block</small></div>'
    .'<div><em>STEP 03</em><b>Honest Status</b><small>Date nikalte hi clear CLOSED / EXPIRED badge</small></div>'
    .'</div>'
    .'<div class="oh6-safe"><b>&#128737; Fake Job Alert se kaise bachein?</b><ul><li>Hamesha official domain (<code>.gov.in</code> / <code>.nic.in</code>) aur Advt No. verify karein.</li><li>Personal UPI, OTP ya WhatsApp link par kabhi fee na bhejein.</li><li>Fraud hone par turant <b>1930</b> dial karein ya <b>cybercrime.gov.in</b> par report karein.</li></ul></div>'
    .'<div class="oh6-vlinks">'
    .($edPg?'<a href="'.esc_url(get_permalink($edPg)).'">Editorial Policy</a>':'')
    .($corPg?'<a class="alt" href="'.esc_url(get_permalink($corPg)).'">Report an Error</a>':'')
    .'</div></div>';

  $faqs = array(
    array('Kya OmniHub Daily par sabhi updates official PDF se verified hote hain?', 'Haan. Har recruitment, result aur answer key direct issuing department ke .gov.in ya .nic.in notification PDF se match karke hi publish hoti hai — exact verification date aur direct PDF link ke saath.'),
    array('Expired ya closed form kaise pehchanein?', 'Date nikalte hi notice par clear CLOSED / EXPIRED badge lag jata hai — kabhi misleading active Apply Now button nahi dikhaya jata.'),
    array('Kya Photo Resizer aur Saved Jobs safe hain?', 'Haan. Dono 100% aapke phone/browser mein local chalte hain — koi login nahi, koi photo upload nahi, aur zero ads.'),
    array('Kya OmniHub Daily sarkari website hai?', 'Nahi. Yeh ek independent informational portal hai jo official government PDFs ko students ke liye saaf aur aasaan bhasha mein organize karta hai.'),
  );
  $o.='<div class="oh6-panel"><h3>Frequently Asked Questions</h3><div class="oh6-faqs">';
  foreach($faqs as $idx=>$fq){
    $o.='<details'.($idx===0?' open':'').'><summary>'.esc_html($fq[0]).'</summary><p>'.esc_html($fq[1]).'</p></details>';
  }
  $o.='</div></div></section>';

  // 7. Mobile App-Style Bottom Tab Bar
  $nav=array(array('Home',home_url('/'),true),array('Result',$cl('result'),false),array('Keys',$cl('answer-key'),false),array('Tools',home_url('/photo-resizer/'),false),array('Saved',home_url('/saved-jobs/'),false));
  $o.='<nav class="oh6-mnav" aria-label="Quick">';
  foreach($nav as $n) if($n[1]) $o.='<a href="'.esc_url($n[1]).'"'.($n[2]?' class="on"':'').'>'.esc_html($n[0]).'</a>';
  $o.='</nav>';

  // Zero-dependency JS: mobile tabs + instant filter + saved jobs count badge
  $o.='<script>(function(){var bs=document.querySelectorAll(".oh6-mtabs button");var ps=document.querySelectorAll(".oh6-board[data-p]");bs.forEach(function(b){b.addEventListener("click",function(){var t=b.getAttribute("data-t");bs.forEach(function(x){x.classList.toggle("on",x===b);});ps.forEach(function(p){p.classList.toggle("oh6-mob-show",p.getAttribute("data-p")===t);});});});'
    .'var fp=document.querySelectorAll(".oh6-fpills button"),qf=document.getElementById("oh6-qfilter"),rows=document.querySelectorAll(".oh6-row[data-type]"),mode="all";'
    .'function applyF(){var q=(qf?qf.value:"").trim().toLowerCase();rows.forEach(function(r){var okM=(mode==="all")||(r.getAttribute("data-mode")===mode)||(r.getAttribute("data-type")===mode);var okQ=!q||r.textContent.toLowerCase().indexOf(q)!==-1;r.style.display=(okM&&okQ)?"":"none";});}'
    .'fp.forEach(function(b){b.addEventListener("click",function(){mode=b.getAttribute("data-f");fp.forEach(function(x){x.classList.toggle("on",x===b);});applyF();});});'
    .'if(qf)qf.addEventListener("input",applyF);'
    .'try{var sc=document.getElementById("oh6-saved-cnt");if(sc){var arr=JSON.parse(localStorage.getItem("ohd_saved_jobs_v1")||"[]")||[];sc.textContent=arr.length;}}catch(e){}'
    .'})();</script>';

  // FAQPage JSON-LD for Google rich results
  $ld = array('@context'=>'https://schema.org','@type'=>'FAQPage','mainEntity'=>array());
  foreach($faqs as $fq){ $ld['mainEntity'][]=array('@type'=>'Question','name'=>$fq[0],'acceptedAnswer'=>array('@type'=>'Answer','text'=>$fq[1])); }
  $o.='<script type="application/ld+json">'.wp_json_encode($ld, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES).'</script>';

  $o.='</div>';
  return $o;
});
add_action('wp_head', function(){ if(!is_front_page()) return; ?>
<style id="ohd6-css">
.home .entry-content>*:not(.ohd6){display:none!important}.home .entry-hero,.home .entry-header{display:none!important}
body.home .content-container.site-container{max-width:1200px!important;padding:0 16px!important}
.ohd6{max-width:1180px;margin:0 auto;padding:18px 0 42px;font-family:'Inter','Noto Sans Devanagari',system-ui,sans-serif;color:#0F172A;display:flex;flex-direction:column;gap:18px}
.oh6-hero{display:grid;grid-template-columns:1.45fr 1fr;gap:22px;align-items:center;background:radial-gradient(ellipse 65% 80% at 88% 12%,rgba(255,90,31,.24),transparent 58%),radial-gradient(ellipse 55% 70% at 10% 92%,rgba(16,185,129,.18),transparent 55%),linear-gradient(135deg,#071936 0%,#0C2B5E 58%,#0F3A7A 100%);color:#FFFFFF;border-radius:22px;padding:34px 32px;box-shadow:0 18px 42px rgba(7,25,54,.22)}
.oh6-pill{display:inline-flex;align-items:center;gap:8px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);padding:5px 13px;border-radius:999px;font-size:12px;font-weight:700;color:#E2E8F0;margin-bottom:12px}
.oh6-pulse{width:8px;height:8px;border-radius:50%;background:#34D399;box-shadow:0 0 0 4px rgba(52,211,153,.25);display:inline-block}
.oh6-hero h1{color:#FFFFFF!important;font-family:'Plus Jakarta Sans','Inter',sans-serif;font-size:clamp(25px,3.6vw,38px)!important;line-height:1.13!important;letter-spacing:-.8px;margin:0 0 10px!important;font-weight:800}
.oh6-hero h1 span{color:#FDBA74}
.oh6-sub{color:#DBEAFE;font-size:14.5px;margin:0 0 18px;line-height:1.55;max-width:560px}
.oh6-search{display:flex;gap:6px;max-width:540px;background:#FFFFFF;border-radius:12px;padding:5px 5px 5px 12px;box-shadow:0 10px 26px rgba(0,0,0,.25)}
.oh6-search input{flex:1;min-width:0;border:0!important;box-shadow:none!important;background:transparent!important;font-size:14.5px!important;padding:9px 8px!important;color:#0F172A}
.oh6-search button{background:#FF5A1F;color:#FFFFFF;border:0;border-radius:9px;padding:0 20px;font-weight:800;font-size:14px;cursor:pointer;min-height:42px}
.oh6-search button:hover{background:#EA580C}
.oh6-chips{display:flex;flex-wrap:wrap;gap:7px;margin-top:14px}
.oh6-chips a{display:inline-flex;align-items:center;gap:5px;background:rgba(255,255,255,.11);border:1px solid rgba(255,255,255,.22);color:#FFFFFF!important;text-decoration:none!important;padding:5px 12px;border-radius:999px;font-size:12.5px;font-weight:700}
.oh6-chips a span{background:rgba(255,255,255,.2);padding:1px 6px;border-radius:999px;font-size:11px}
.oh6-chips a:hover{background:#FFFFFF;color:#071936!important}
.oh6-chip-alt{background:#FF5A1F!important;border-color:#FF5A1F!important}
.oh6-kpi{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);border-radius:16px;padding:16px}
.oh6-kh{display:flex;justify-content:space-between;align-items:center;font-size:11.5px;font-weight:800;color:#E2E8F0;margin-bottom:10px;letter-spacing:.4px}
.oh6-kh b{color:#6EE7B7}
.oh6-kg{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
.oh6-kg>div{background:rgba(7,25,54,.55);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:12px}
.oh6-kg strong{display:block;font-size:24px;font-weight:900;line-height:1.1;font-variant-numeric:tabular-nums}
.oh6-kg small{display:block;font-size:12px;color:#CBD5E1;margin-top:3px}
.oh6-urgent{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;background:#FFF7ED;border:1px solid #FDBA74;border-left:4px solid #FF5A1F;border-radius:12px;padding:12px 16px;text-decoration:none!important;color:#0F172A!important}
.oh6-urgent>div{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13.5px;min-width:0}
.oh6-urgent em{font-style:normal;background:#FF5A1F;color:#FFFFFF;font-size:11px;font-weight:800;padding:3px 9px;border-radius:999px;white-space:nowrap}
.oh6-urgent b{color:#7C2D12}.oh6-urgent strong{color:#C2410C;font-size:13px;white-space:nowrap}
.oh6-spot{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.oh6-st{background:#FFFFFF;border:1px solid #E2E8F0;border-top:4px solid #059669;border-radius:13px;padding:14px;text-decoration:none!important;display:flex;flex-direction:column;gap:6px;box-shadow:0 3px 12px rgba(7,25,54,.04);transition:transform .14s}
.oh6-st:hover{transform:translateY(-2px)}
.oh6-st em{font-style:normal;align-self:flex-start;font-size:11px;font-weight:800;padding:2px 8px;border-radius:6px}
.oh6-st b{font-size:13.5px;font-weight:800;color:#0F172A;line-height:1.3}.oh6-st small{font-size:12px;color:#64748B}
.oh6-mtabs{display:none;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px}
.oh6-mtabs button{padding:9px 4px;border-radius:10px;border:1.5px solid #CBD5E1;background:#FFFFFF;color:#334155;font-size:12px;font-weight:800;cursor:pointer}
.oh6-mtabs button.on{background:var(--tc);border-color:var(--tc);color:#FFFFFF}
.oh6-boards{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;align-items:stretch}
.oh6-board{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;box-shadow:0 4px 16px rgba(7,25,54,.05);display:flex;flex-direction:column}
.oh6-bh{display:flex;justify-content:space-between;align-items:center;padding:13px 16px;color:#FFFFFF}
.oh6-b-jobs .oh6-bh{background:linear-gradient(135deg,#047857,#059669)}
.oh6-b-res .oh6-bh{background:linear-gradient(135deg,#1E40AF,#1D4ED8)}
.oh6-b-key .oh6-bh{background:linear-gradient(135deg,#5B21B6,#6D28D9)}
.oh6-bh h2{color:#FFFFFF!important;font-size:16px!important;font-weight:800!important;margin:0!important}
.oh6-bh a{color:#FFFFFF!important;font-size:12px;font-weight:700;text-decoration:none!important;background:rgba(255,255,255,.18);padding:3px 10px;border-radius:999px}
.oh6-bl{padding:4px 0;flex:1}
.oh6-row{display:grid;grid-template-columns:1fr auto;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #F1F5F9;text-decoration:none!important}
.oh6-row:last-child{border-bottom:0}.oh6-row:hover{background:#F8FAFC}
.oh6-rt b{display:block;font-size:13.5px;line-height:1.38;color:#0F172A;font-weight:700}.oh6-row:hover .oh6-rt b{color:#1D4ED8}
.oh6-rt small{display:flex;flex-wrap:wrap;align-items:center;gap:5px;font-size:12px;color:#64748B;margin-top:4px}
.oh6-rt em{font-style:normal;font-size:10.5px;font-weight:800;padding:1px 6px;border-radius:5px;white-space:nowrap}
.oh6-arr{color:#94A3B8;font-size:19px}
.oh6-empty-col{padding:20px 16px;color:#475569;font-size:13.5px;line-height:1.55}
.oh6-empty-col b{display:block;color:#071936;margin-bottom:5px}.oh6-empty-col p{margin:0 0 12px;color:#64748B}
.oh6-mon{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
.oh6-mon span{font-size:11.5px;font-weight:700;color:#047857;background:#ECFDF5;border:1px solid #A7F3D0;border-radius:999px;padding:3px 9px}
.oh6-empty-col a{display:inline-block;padding:8px 13px;border-radius:8px;background:#ECFDF5;color:#047857!important;font-weight:700;text-decoration:none!important;font-size:12.5px;border:1px solid #A7F3D0}
.oh6-modes{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:stretch}
.oh6-mcard{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;box-shadow:0 4px 16px rgba(7,25,54,.05);display:flex;flex-direction:column}
.oh6-mh{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:13px 16px;color:#FFFFFF}
.oh6-m-on .oh6-mh{background:linear-gradient(135deg,#0C2B5E,#1D4ED8)}
.oh6-m-off .oh6-mh{background:linear-gradient(135deg,#B45309,#D97706)}
.oh6-mh h3{color:#FFFFFF!important;font-size:15.5px!important;font-weight:800!important;margin:0!important}
.oh6-mh span{background:rgba(255,255,255,.2);color:#FFFFFF;font-size:11.5px;font-weight:800;padding:3px 9px;border-radius:999px;white-space:nowrap}
.oh6-mb{display:flex;flex-direction:column;flex:1;justify-content:space-between}
.oh6-mnote{padding:14px 16px;color:#475569;font-size:13px;line-height:1.5}
.oh6-mnote b{display:block;color:#071936;margin-bottom:4px}.oh6-mnote p{margin:0}
.oh6-mguide{background:#F8FAFC;border-top:1px solid #E2E8F0;padding:12px 16px;font-size:12.5px;color:#334155}
.oh6-mguide>b{display:block;color:#071936;margin-bottom:5px;font-size:12.5px}
.oh6-mguide ol{margin:0;padding-left:18px;line-height:1.55}
@media(max-width:767px){.oh6-modes{grid-template-columns:1fr}}
.oh6-split,.oh6-split2{display:grid;grid-template-columns:1.25fr 1fr;gap:16px}
.oh6-panel{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;padding:20px;box-shadow:0 4px 14px rgba(7,25,54,.04)}
.oh6-panel h3{font-size:16.5px!important;color:#071936!important;font-weight:800!important;margin:0 0 12px!important}
.oh6-bgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.oh6-bc{background:#F8FAFC;border:1px solid #E2E8F0;border-radius:11px;padding:10px 12px;text-decoration:none!important}
.oh6-bc:hover{background:#FFFFFF;border-color:#94A3B8}
.oh6-bc b{display:block;font-size:13.5px;color:#071936}.oh6-bc small{display:block;font-size:11.5px;font-weight:700;margin-top:2px}
.oh6-bc-off small{color:#64748B}
.oh6-arch-wrap{margin-top:14px;padding-top:12px;border-top:1px solid #F1F5F9}
.oh6-arch-wrap h4{font-size:12px!important;color:#64748B!important;margin:0 0 8px!important;text-transform:uppercase;letter-spacing:.4px}
.oh6-arch{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:8px;padding:8px 10px;border:1px solid #E2E8F0;border-radius:9px;margin-bottom:6px;text-decoration:none!important;color:#475569!important;font-size:12.5px;font-weight:600}
.oh6-arch .ohb{margin:0!important}
.oh6-tool{background:linear-gradient(135deg,#071936,#0C2B5E 65%,#0F3A7A);color:#FFFFFF;border-radius:16px;padding:22px;display:flex;flex-direction:column;justify-content:space-between;gap:14px;box-shadow:0 8px 24px rgba(7,25,54,.18)}
.oh6-tool em{font-style:normal;font-size:11.5px;font-weight:800;color:#FDBA74;letter-spacing:.4px}
.oh6-tool h3{color:#FFFFFF!important;font-size:21px!important;margin:6px 0!important}.oh6-tool p{color:#DBEAFE;font-size:13.5px;margin:0;line-height:1.55}
.oh6-tbtn{align-self:flex-start;background:#FF5A1F;color:#FFFFFF!important;text-decoration:none!important;font-weight:800;font-size:13.5px;padding:10px 18px;border-radius:10px}
.oh6-next{font-size:12px;color:#94A3B8}
.oh6-steps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.oh6-steps>div{background:#F8FAFC;border:1px solid #E2E8F0;border-radius:11px;padding:11px}
.oh6-steps em{font-style:normal;font-size:11px;font-weight:800;color:#FF5A1F}.oh6-steps b{display:block;font-size:13.5px;color:#071936;margin:3px 0}.oh6-steps small{font-size:12px;color:#64748B;line-height:1.4}
.oh6-vlinks{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.oh6-vlinks a{padding:8px 14px;border-radius:9px;background:#071936;color:#FFFFFF!important;text-decoration:none!important;font-weight:700;font-size:13px}
.oh6-vlinks a.alt{background:#F1F5F9;color:#071936!important;border:1px solid #CBD5E1}
.oh6-faqs{display:flex;flex-direction:column;gap:8px}
.oh6-faqs details{border:1px solid #E2E8F0;border-radius:10px;padding:9px 12px;background:#F8FAFC}
.oh6-faqs details[open]{background:#FFFFFF}
.oh6-faqs summary{font-size:13px;font-weight:700;color:#071936;cursor:pointer}
.oh6-faqs p{font-size:12.5px;color:#475569;margin:6px 0 0;line-height:1.5}
.oh6-filter{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;padding:10px 12px;margin-bottom:12px;box-shadow:0 3px 10px rgba(7,25,54,.04)}
.oh6-fpills{display:flex;flex-wrap:wrap;gap:6px}
.oh6-fpills button{padding:6px 12px;border-radius:999px;border:1.5px solid #CBD5E1;background:#F8FAFC;color:#334155;font-size:12px;font-weight:700;cursor:pointer}
.oh6-fpills button.on{background:#071936;border-color:#071936;color:#FFFFFF}
#oh6-qfilter{min-width:210px;flex:1;max-width:300px;padding:7px 12px!important;border:1.5px solid #CBD5E1!important;border-radius:999px!important;font-size:13px!important;color:#0F172A;background:#F8FAFC}
.oh6-tbtns{display:flex;flex-wrap:wrap;gap:8px}
.oh6-tbtn-alt{background:#059669!important}
.oh6-safe{margin-top:12px;background:#FFFBEB;border:1px solid #FCD34D;border-left:4px solid #D97706;border-radius:10px;padding:10px 12px;font-size:12.5px;color:#78350F;line-height:1.5}
.oh6-safe>b{display:block;color:#92400E;margin-bottom:4px}
.oh6-safe ul{margin:0;padding-left:18px}
.oh6-safe code{background:rgba(255,255,255,.7);padding:0 4px;border-radius:4px;font-size:11.5px}
.oh6-mnav{display:none}
@media(max-width:960px){.oh6-hero{grid-template-columns:1fr}.oh6-spot{grid-template-columns:repeat(2,1fr)}.oh6-split,.oh6-split2{grid-template-columns:1fr}.oh6-bgrid,.oh6-steps{grid-template-columns:repeat(2,1fr)}#oh6-qfilter{max-width:none;width:100%}}
@media(max-width:767px){
  .oh6-mtabs{display:grid}
  .oh6-boards{grid-template-columns:1fr}
  .oh6-board[data-p]{display:none}
  .oh6-board[data-p].oh6-mob-show{display:flex}
}
@media(max-width:640px){
  .oh6-hero{padding:22px 16px;border-radius:16px}
  .oh6-search{flex-direction:column;padding:6px}.oh6-search button{width:100%}
  .oh6-steps{grid-template-columns:1fr}
  .oh6-mnav{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:999;background:#FFFFFF;border-top:1px solid #CBD5E1;box-shadow:0 -4px 16px rgba(7,25,54,.08)}
  .oh6-mnav a{flex:1;min-height:52px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#64748B!important;text-decoration:none!important}
  .oh6-mnav a.on{color:#071936!important;box-shadow:inset 0 3px 0 #FF5A1F}
  .ohd6{padding-bottom:70px}
}
</style>
<?php }, 100);
PHP;

$snippet_11 = <<<'PHP'
if(!function_exists('ohd_info')){
function ohd_date($v){
  if(preg_match_all('#(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})#',$v,$m,PREG_SET_ORDER)){
    $d=end($m); return sprintf('%04d-%02d-%02d',$d[3],$d[2],$d[1]);
  }
  if(preg_match('#(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(20\d\d)#i',$v,$m)){
    $ts=strtotime($m[0]); return $ts?gmdate('Y-m-d',$ts):null;
  }
  return null;
}
function ohd_info($pid){
  static $cache=array(); if(isset($cache[$pid])) return $cache[$pid];
  $html=get_post_field('post_content',$pid); $rows=array();
  if(preg_match_all('#<th>([^<]*)</th>\s*<td[^>]*>(.*?)</td>#s',$html,$m,PREG_SET_ORDER)) foreach($m as $r){ $k=trim(wp_strip_all_tags($r[1])); if(!isset($rows[$k])) $rows[$k]=trim($r[2]); }
  $txt=function($k) use($rows){ return isset($rows[$k])?trim(html_entity_decode(wp_strip_all_tags($rows[$k]))):''; };
  $href=function($k) use($rows){ return (isset($rows[$k]) && preg_match('#href="([^"]+)"#',$rows[$k],$h))?$h[1]:''; };
  $ut=strtolower($txt('Update Type')); $slugs=wp_list_pluck(get_the_category($pid),'slug');
  $title=get_the_title($pid);
  if(strpos($ut,'answer')!==false || in_array('answer-key',$slugs)) $type='answer';
  elseif(strpos($ut,'result')!==false || in_array('result',$slugs)) $type='result';
  elseif(strpos($ut,'admit')!==false || in_array('admit-card',$slugs)) $type='admit';
  elseif(strpos($ut,'walk')!==false || stripos($title,'walk-in')!==false || stripos($title,'walk in')!==false) $type='walkin';
  elseif($ut==='' || strpos($ut,'recruit')!==false || strpos($ut,'job')!==false) $type='job';
  else $type='notice';
  $labels=array('job'=>'Government Job','walkin'=>'Walk-in','result'=>'Result','answer'=>'Answer Key','admit'=>'Admit Card','notice'=>'Notice');
  $today=current_time('Y-m-d'); $key=null; $keylbl=''; $st='Official Update'; $cls='blue';
  if($type==='answer'){ $w=$txt('Objection Window'); $end=ohd_date($w); $closed=$txt('Objection Status')!=='' || ($end && $end<$today); $st=$closed?'Objection Closed':'Objection Open'; $cls=$closed?'gray':'green'; $key=$end; $keylbl='Objection last date'; }
  elseif($type==='result'){ $st='Result Out'; $cls='blue'; }
  elseif($type==='admit'){ $st='Admit Card Out'; $cls='blue'; }
  elseif($type==='walkin'){ $key=ohd_date($txt('Interview Date')) ?: ohd_date($txt('Exam Date')) ?: ohd_date($txt('Examination Date')) ?: ohd_date($title); $keylbl='Interview date'; }
  elseif($type==='job'){ foreach(array('Last Date','Last Date to Apply','Application Last Date') as $k){ $d=ohd_date($txt($k)); if($d){$key=$d;break;} } $keylbl='Last date'; }
  $days=null;
  if(in_array($type,array('job','walkin'))){
    if(!$key){ $st='Review Required'; $cls='yellow'; }
    else { $days=(int)floor((strtotime($key)-strtotime($today))/86400);
      if($days<0){ $st=$type==='walkin'?'Expired':'Closed'; $cls='red'; }
      elseif($days<=3){ $st=$days===0?'Last Day!':'Closing Soon'; $cls='orange'; }
      elseif($days<=7){ $st='Closing Soon'; $cls='orange'; }
      else { $st='Open'; $cls='green'; } } }
  $org=$txt('Organization') ?: $txt('Recruiting Organization');
  $short=preg_match('/^(SSC|NIT Patna|BPSC|BSSC|BTSC|CSBC|SHSB|BPSSC|IGIMS|UPSC|RRB|UPPSC|UPSSSC|IBPS|JSSC|JPSC|BSEB|AIIMS|District Court|District Administration)/i',$title,$mm)?$mm[1]:($org?$org:'Notice');
  $vac=$txt('Total Vacancies')?:($txt('Total Posts')?:$txt('Vacancy'));
  $advt=(preg_match('#<td>Advertisement No\.</td>\s*<td>([^<]+)</td>#i',$html,$am)?trim($am[1]):'')
    ?: $txt('Advertisement Number')
    ?: get_post_meta($pid,'omnihub_advertisement_number',true);
  $advt = trim((string) $advt);
  if ($advt === '' || preg_match('/^\d{1,2}$/', $advt) || preg_match('/^(?:n\/?a|nil|none|-+)$/i', $advt) || stripos($advt, 'refer official') !== false || stripos($advt, 'not specified') !== false) $advt = '';
  $pdf=$href('Official Notification PDF') ?: $href('Archived Notification PDF');
  $apply=$href('Apply Online');
  $mode=''; $mode_label='';
  if($type==='walkin'){ $mode='walkin'; $mode_label='Walk-In (Offline)'; }
  elseif($type==='job'){
    $plain=wp_strip_all_tags($html);
    if($apply){ $mode='online'; $mode_label='Online Form'; }
    elseif(preg_match('/\b(offline|speed\s+post|registered\s+post|by\s+hand|by\s+post|prescribed\s+(?:format|proforma))\b|डाक\s+द्वारा|ऑफलाइन/iu',$plain)){ $mode='offline'; $mode_label='Offline Form'; }
    else { $mode='online'; $mode_label='Online Form'; }
  }
  $cache[$pid]=array('type'=>$type,'label'=>$labels[$type],'status'=>$st,'cls'=>$cls,'key'=>$key,'keylbl'=>$keylbl,'days'=>$days,'active'=>in_array($cls,array('green','orange')) && in_array($type,array('job','walkin')),
    'mode'=>$mode,'mode_label'=>$mode_label,
    'org'=>$org,'short'=>$short,'pdf'=>$pdf,'apply'=>$apply,'site'=>$href('Official Website'),'advt'=>$advt,
    'vac'=>$vac,'qual'=>$txt('Qualification'),'rows'=>$rows);
  return $cache[$pid];
}
function ohd_fmt($ymd){ return $ymd?date_i18n('d M Y',strtotime($ymd)):''; }
function ohd_badges($i,$verified=true){ return (stripos($i['status'],$i['label'])===false?'<span class="ohb ohb-type">'.esc_html($i['label']).'</span>':'').(!empty($i['mode_label'])?'<span class="ohb '.($i['mode']==='online'?'ohb-mode-on':'ohb-mode-off').'">'.esc_html($i['mode_label']).'</span>':'').'<span class="ohb ohb-'.$i['cls'].'">'.esc_html($i['status']).'</span>'.($verified?'<span class="ohb ohb-ver">&#10003; Verified</span>':''); }
}
add_filter('comments_open',function($o,$id){ return get_post_type($id)==='post'?false:$o; },10,2);
add_action('wp_head',function(){ ?>
<style id="ohd-core-css">
.ohb{display:inline-flex;align-items:center;font-size:11.5px;font-weight:700;line-height:1;padding:5px 10px;border-radius:999px;margin:0 6px 6px 0;white-space:nowrap}
.ohb-type{background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE}.ohb-ver{background:#ECFDF5;color:#047857;border:1px solid #A7F3D0}
.ohb-green{background:#059669;color:#FFFFFF}.ohb-orange{background:#F97316;color:#FFFFFF}.ohb-red{background:#DC2626;color:#FFFFFF}
.ohb-gray{background:#64748B;color:#FFFFFF}.ohb-blue{background:#1D4ED8;color:#FFFFFF}.ohb-yellow{background:#F59E0B;color:#FFFFFF}
.ohb-mode-on{background:#DBEAFE;color:#1E40AF;border:1px solid #93C5FD}.ohb-mode-off{background:#FEF3C7;color:#92400E;border:1px solid #FCD34D}
</style>
<?php },5);
PHP;

$updates = array(7 => $snippet_7, 8 => $snippet_8, 9 => $snippet_9, 10 => $snippet_10, 11 => $snippet_11);

foreach ($updates as $id => $code) {
    try {
        token_get_all("<?php\n" . $code . "\n", TOKEN_PARSE);
    } catch (ParseError $e) {
        fwrite(STDERR, "SYNTAX_ERROR snippet #{$id}: " . $e->getMessage() . " (line " . $e->getLine() . ")\n");
        exit(1);
    }
    echo "SYNTAX_OK snippet #{$id}\n";
}

foreach ($updates as $id => $code) {
    $res = $wpdb->update($table, array('code' => $code), array('id' => $id), array('%s'), array('%d'));
    if ($res === false) {
        fwrite(STDERR, "DB_ERROR updating snippet #{$id}: {$wpdb->last_error}\n");
        exit(1);
    }
    echo "UPDATED snippet #{$id} bytes=" . strlen($code) . "\n";
}

delete_transient('code_snippets_active_snippets');
wp_cache_flush();
echo "UPGRADE_SNIPPETS_V6: OK\n";
