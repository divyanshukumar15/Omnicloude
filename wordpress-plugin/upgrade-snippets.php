<?php
/**
 * Safe WP-CLI upgrade script for OmniHub Daily Code Snippets #7-#11.
 *
 * Always run via: wp eval-file upgrade-snippets.php
 * - Backs up current snippets #7-#11 to $HOME/.omnihub-snippets-backup-<timestamp>.json first
 * - Fixes: missing Quick Fact tiles in hero card, mismatched Last verified dates,
 *          expired/closed hero state, broken <details> strip, dynamic copyright year,
 *          live-count homepage chips, active fallback feed when Latest Jobs has 0 posts,
 *          WhatsApp/Telegram share strip, expanded org/advt parsers, header logo sizing.
 * - Cleans broken OCR title on Draft #1981 (keeps it as draft).
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

global $wpdb;
$table = $wpdb->prefix . 'snippets';
$exists = $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $table));
if ($exists !== $table) {
    fwrite(STDERR, "ERROR: snippets table {$table} not found\n");
    exit(1);
}

$ids = array(7, 8, 9, 10, 11);
$backup_rows = $wpdb->get_results("SELECT id, name, scope, active, code FROM {$table} WHERE id IN (7,8,9,10,11) ORDER BY id ASC", ARRAY_A);
if (empty($backup_rows)) {
    fwrite(STDERR, "ERROR: snippets #7-#11 not found\n");
    exit(1);
}

$home = getenv('HOME') ?: '/tmp';
$backup_file = $home . '/.omnihub-snippets-backup-' . gmdate('Ymd-His') . '.json';
file_put_contents($backup_file, wp_json_encode($backup_rows, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
echo "BACKUP_SAVED={$backup_file} count=" . count($backup_rows) . "\n";

$snippet_7 = <<<'PHP'
add_action('wp_head', function(){ ?>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@600;700;800&family=Noto+Sans:wght@400;500;600&family=Noto+Sans+Devanagari:wght@400;600;700&display=swap" rel="stylesheet">
<style id="ohd-brand-styles">
:root{--ohd-navy:#0B3D91;--ohd-navy2:#072a66;--ohd-orange:#FF7A00;--ohd-green:#12A150;--ohd-ink:#0F172A;--ohd-mut:#5B6B7C;--ohd-line:#E2E8F0;--ohd-bg:#F5F8FC;--oh-navy:#0B3D91;--oh-green:#12A150;--oh-orange:#FF7A00;--oh-red:#C94141;--oh-bg:#F5F8FC;--oh-text:#0F172A;--oh-muted:#5B6B7C;--oh-line:#E2E8F0}
body{font-family:'Noto Sans','Noto Sans Devanagari',system-ui,sans-serif;background:var(--ohd-bg);color:var(--ohd-ink)}
h1,h2,h3,h4,.site-title{font-family:'Poppins','Noto Sans','Noto Sans Devanagari',sans-serif}
#masthead,.site-header-row-container-inner{background:#fff!important}
#masthead{box-shadow:0 2px 12px rgba(15,23,42,.06);border-top:4px solid var(--ohd-orange)}
.site-header-main-section-left .site-title{color:var(--ohd-navy)!important;font-weight:800;font-size:20px}
.custom-logo-link img,.site-branding img.custom-logo,.site-logo img{max-height:44px!important;width:auto!important;height:auto!important;object-fit:contain}
.main-navigation .primary-menu-container>ul>li.menu-item>a{font-weight:600;color:var(--ohd-ink);padding-left:.65em!important;padding-right:.65em!important;font-size:15px}
.main-navigation .primary-menu-container>ul>li.menu-item>a:hover,.main-navigation .current-menu-item>a{color:var(--ohd-orange)!important}
.site-header-main-section-right .main-navigation ul{flex-wrap:nowrap}
.ohd-tool{margin:0 auto;background:#fff;border:1px solid var(--ohd-line);border-radius:16px;padding:22px;max-width:560px}
.ohd-tool label{display:block;font-weight:600;margin:12px 0}.ohd-tool input{display:block;width:100%;margin-top:6px}
.ohd-tool button{background:var(--ohd-orange);color:#fff;border:0;border-radius:10px;padding:12px 24px;font-weight:700;margin-top:8px}
.ohd-out{margin-top:14px;font-size:20px;font-weight:700;color:var(--ohd-green)}.ohd-note{color:var(--ohd-mut);font-size:13px}
.page-id-1936 .entry-hero-container-inner,.page-id-1936 .content-area{margin-top:20px!important;margin-bottom:30px!important}
.site-footer{background:var(--ohd-navy2)!important}.site-footer,.site-footer a{color:#dbe6ff!important}
.site-footer .site-info{font-size:0}.site-footer .site-info::after{content:"© <?php echo esc_attr(gmdate('Y')); ?> OmniHub Daily · Official PDF se Verified Sarkari Naukri, Result & Admit Card";font-size:14px}
</style>
<?php });
PHP;

$snippet_8 = <<<'PHP'
add_action('wp_head', function(){ if(!is_singular('post')) return; ?>
<style id="ohd-post-design">
.omnihub-govjob-notification{font-size:16px;line-height:1.7;color:#0F172A}
.omnihub-govjob-notification .omnihub-lead{font-size:16px;background:#F8FAFC;border-radius:12px;padding:14px 16px;border:1px solid #E2E8F0;margin:0 0 16px}
.omnihub-govjob-notification table{width:100%;border-collapse:separate!important;border-spacing:0;border:1px solid #E2E8F0!important;border-radius:12px;overflow:hidden;margin:0 0 18px;background:#fff;box-shadow:0 2px 10px rgba(15,23,42,.04)}
.omnihub-govjob-notification table th,.omnihub-govjob-notification table td{padding:11px 14px!important;border:0!important;border-bottom:1px solid #EEF2F7!important;text-align:left;vertical-align:top;overflow-wrap:anywhere}
.omnihub-govjob-notification tbody th{width:38%;background:#F1F5FB;color:#0B3D91;font-weight:600}
.omnihub-govjob-notification thead th{background:#0B3D91!important;color:#fff!important}
.omnihub-govjob-notification tbody tr:last-child th,.omnihub-govjob-notification tbody tr:last-child td{border-bottom:0!important}
.omnihub-govjob-notification ol{counter-reset:s;list-style:none;padding:0;margin:0 0 16px}
.omnihub-govjob-notification ol>li{counter-increment:s;position:relative;padding:10px 12px 10px 52px;margin:0 0 8px;background:#fff;border:1px solid #E2E8F0;border-radius:10px}
.omnihub-govjob-notification ol>li:before{content:counter(s);position:absolute;left:12px;top:10px;width:28px;height:28px;border-radius:50%;background:#12A150;color:#fff;font-weight:700;display:flex;align-items:center;justify-content:center;font-size:14px}
.omnihub-govjob-notification .omnihub-links-table td a,.omnihub-govjob-notification .omnihub-links-table td a:visited{display:inline-block;background:#12A150;color:#fff!important;padding:8px 16px;border-radius:8px;font-weight:600;text-decoration:none}
.omnihub-govjob-notification .omnihub-links-table td a.omnihub-pdf-archived{background:#57606a!important}
.omnihub-govjob-notification .omnihub-internal-links{list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}
.omnihub-govjob-notification .omnihub-internal-links a{display:inline-block;padding:8px 14px;border-radius:999px;border:1px solid #0B3D91;color:#0B3D91;font-weight:600;text-decoration:none;font-size:14px}
.omnihub-govjob-notification .omnihub-internal-links a:hover{background:#0B3D91;color:#fff}
.omnihub-govjob-notification .omnihub-evidence-table td:last-child a{font-size:13px;background:#EEF4FF;padding:3px 10px;border-radius:999px;text-decoration:none;color:#0B3D91;font-weight:600}
.omnihub-govjob-notification p:has(>strong:first-child+br){background:#fff;border:1px solid #E2E8F0;border-left:4px solid #0B3D91;border-radius:10px;padding:12px 14px}
.ohd-share-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:18px 0;padding:12px 14px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px}
.ohd-share-bar span{font-weight:700;font-size:14px;color:#0B3D91;margin-right:4px}
.ohd-share-btn{display:inline-flex;align-items:center;min-height:36px;padding:0 14px;border-radius:999px;color:#fff!important;font-weight:600;font-size:13px;text-decoration:none!important}
.ohd-share-wa{background:#128C7E}.ohd-share-tg{background:#0088CC}
@media(max-width:600px){.omnihub-govjob-notification tbody th{width:42%}.omnihub-govjob-notification table th,.omnihub-govjob-notification table td{padding:9px 10px!important;font-size:15px}}
</style>
<?php }, 99);
PHP;

$snippet_9 = <<<'PHP'
add_filter('the_content', function($html){
  if (!is_singular('post') || !function_exists('ohd_info') || strpos($html,'omnihub-govjob-notification')===false || strpos($html,'ohd-hero-card')!==false) return $html;
  $pid=get_the_ID(); $i=ohd_info($pid); $r=$i['rows'];
  $tx=function($k) use($r){ return isset($r[$k])?trim(html_entity_decode(wp_strip_all_tags($r[$k]))):''; };
  $bad=function($v){ return $v==='' || preg_match('/nahi|not specified|as per|nahin|spasht roop/i',$v); };
  $pick=function($keys) use($tx,$bad){ $o=array(); foreach($keys as $l=>$ks){ foreach((array)$ks as $k){ $v=$tx($k); if(!$bad($v)){ $o[$l]=$v; break; } } } return $o; };
  $isClosed = in_array($i['cls'], array('red','gray'), true) && in_array($i['type'], array('job','walkin'), true);
  switch($i['type']){
    case 'answer':
      $t=$pick(array('Objection Window'=>'Objection Window','Objection Fee'=>'Objection Fee','Response Sheet'=>'Response Sheet Available','Exam Date'=>'Examination Date'));
      $b1=array('View Answer Key PDF',$i['pdf']);
      $b2=array($i['status']==='Objection Open'?'Raise Objection':'Official Website',$i['status']==='Objection Open'?($i['apply']?:$i['site']):$i['site']);
      break;
    case 'result':
      $t=$pick(array('Qualified'=>'Qualified / Shortlisted','Next Stage'=>'Next Stage','Exam Date'=>'Examination Date','Notice Date'=>'Notice Date'));
      $b1=array('Download Result PDF',$i['pdf']);
      $b2=array('Check on Official Site',$i['apply']?:$i['site']);
      break;
    case 'admit':
      $t=$pick(array('Exam Date'=>'Examination Date','Exam Date(s)'=>'Exam Date(s)','Region'=>'Region'));
      $b1=array('Download Admit Card',$i['apply']?:$i['site']);
      $b2=array('Official Notice PDF',$i['pdf']);
      break;
    case 'walkin':
      $t=$pick(array('Interview Date'=>'Interview Date','Reporting'=>'Reporting Time','Salary'=>'Salary / Remuneration','Department'=>'Department','Venue'=>'Venue'));
      if ($isClosed) {
        $b1=array('View Archived Notice (Closed)',$i['pdf']);
        $b2=array('Official Website',$i['site']);
      } else {
        $b1=array('Download Notice PDF',$i['pdf']);
        $b2=array('Official Website',$i['site']);
      }
      break;
    default:
      $t=$pick(array('Total Vacancy'=>array('Total Vacancies','Total Posts','Vacancy'),'Last Date'=>array('Last Date','Last Date to Apply','Application Last Date'),'Qualification'=>'Qualification','Age Limit'=>'Age Limit'));
      if ($isClosed) {
        $b1=array('View Archived Notice (Closed)',$i['pdf']);
        $b2=array('Official Website',$i['site']);
      } else {
        $b1=array('Apply Now',$i['apply']);
        $b2=array('Official Notification PDF',$i['pdf']);
      }
  }
  $pages=array(); if(preg_match('#omnihub-evidence-table.*?</table>#s',$html,$em) && preg_match_all('#>Page (\d+)<#',$em[0],$pm)) $pages=array_values(array_unique($pm[1])); sort($pages);
  $tiles=''; foreach(array_slice($t,0,4,true) as $l=>$v) $tiles.='<div class="ohd-tile"><span>'.esc_html($l).'</span><b>'.esc_html(mb_strimwidth($v,0,90,'…')).'</b></div>';
  $tilesHtml = $tiles ? '<div class="ohd-tiles">'.$tiles.'</div>' : '';
  $btn=function($b,$cls){ return $b[1]?'<a class="ohd-btn '.$cls.'" href="'.esc_url($b[1]).'" target="_blank" rel="noopener noreferrer">'.esc_html($b[0]).'</a>':''; };
  $note='';
  if($i['cls']==='red') $note='<p class="ohd-warn">'.($i['type']==='walkin'?'&#9201; Interview date nikal chuki hai. Ye notice ab archived record hai.':'&#9201; Last date nikal chuki hai. Ab is bharti me apply nahi ho sakta.').'</p>';
  elseif($i['key'] && $i['days']!==null && $i['days']>=0) $note='<p class="ohd-dl">'.esc_html(ucfirst($i['keylbl'])).': <b>'.esc_html(ohd_fmt($i['key'])).'</b> ('.($i['days']==0?'Aaj last din!':esc_html($i['days']).' din bache').')</p>';
  // Use stored pipeline Last verified date first so hero card matches the official verified record (no date mismatch).
  $verifiedDate = '';
  if (preg_match('#Last verified:\s*</strong>\s*([^<]+)#i', $html, $vm)) {
    $verifiedDate = trim(wp_strip_all_tags($vm[1]));
  }
  if (!$verifiedDate) {
    $verifiedDate = get_the_modified_date('d M Y') . ' (IST)';
  }
  $vcardTitle = $isClosed ? '&#9201; Archived Official Record' : '&#10003; Official source se verified';
  $vcardCls = $isClosed ? 'ohd-vcard ohd-vcard--closed' : 'ohd-vcard';
  $ver='<div class="'.$vcardCls.'"><b>'.$vcardTitle.'</b><ul>'
    .($i['org']?'<li>Source: '.esc_html($i['org']).'</li>':'')
    .($i['advt']?'<li>Advt / Notice No.: '.esc_html($i['advt']).'</li>':'')
    .'<li>Last verified: '.esc_html($verifiedDate).'</li>'
    .($pages?'<li>Evidence: Official PDF page '.esc_html(implode(', ',$pages)).'</li>':'')
    .'</ul></div>';
  $mainBtnCls = $isClosed ? 'ohd-btn-archived' : 'ohd-btn-main';
  $hero='<div class="ohd-hero-card'.($isClosed?' ohd-hero-card--closed':'').'"><div class="ohd-badges">'.ohd_badges($i, !$isClosed).'</div>'.$note.$tilesHtml.'<div class="ohd-btns">'.$btn($b1,$mainBtnCls).$btn($b2,'ohd-btn-alt').'</div>'.$ver.'</div>';
  $html=preg_replace('#(<article class="omnihub-govjob-notification"[^>]*>)#','$1'.str_replace('$','\$',$hero),$html,1);
  $html=preg_replace('#<tr>\s*<th>Official Notice Title</th>\s*<td>.*?</td>\s*</tr>#s','',$html);
  $html=preg_replace('#<td>\s*(Notice me (sankhya )?nahi di gayi|Not specified in (the )?(official )?notice)\s*</td>#i','<td class="ohd-na">Official PDF me spasht nahi diya gaya.</td>',$html);
  $lbl=array('result'=>'Check Result','answer'=>'Answer Key / Response Sheet','admit'=>'Download Admit Card','walkin'=>'','notice'=>'Official Link');
  if(isset($lbl[$i['type']])){ $html=$lbl[$i['type']]===''?preg_replace('#<tr>\s*<th>Apply Online</th>.*?</tr>#s','',$html):str_replace('<th>Apply Online</th>','<th>'.$lbl[$i['type']].'</th>',$html); }
  if($isClosed) {
    $html=preg_replace('#<tr>\s*<th>Apply Online</th>.*?</tr>#s','',$html);
    $html=preg_replace('#<tr>\s*<th>Official Notification PDF</th>\s*<td>\s*<a([^>]*)>[^<]*</a>\s*</td>\s*</tr>#is','<tr><th>Archived Notification PDF</th><td><a class="omnihub-pdf-archived"$1>View Archived Notice (Closed)</a></td></tr>',$html);
  }
  // WhatsApp & Telegram one-tap share strip (beats competitors on mobile sharing).
  $shareUrl = rawurlencode(get_permalink($pid));
  $shareText = rawurlencode(get_the_title($pid) . ' — Official Verified Update on OmniHub Daily: ');
  $html .= '<div class="ohd-share-bar"><span>Share:</span>'
    .'<a class="ohd-share-btn ohd-share-wa" href="https://wa.me/?text='.$shareText.$shareUrl.'" target="_blank" rel="noopener noreferrer">WhatsApp</a>'
    .'<a class="ohd-share-btn ohd-share-tg" href="https://t.me/share/url?url='.$shareUrl.'&text='.$shareText.'" target="_blank" rel="noopener noreferrer">Telegram</a>'
    .'</div>';
  // Related Updates: self-excluding, same org first, then same notice type.
  $cand=get_posts(array('post_type'=>'post','post_status'=>'publish','numberposts'=>40,'exclude'=>array($pid)));
  usort($cand,function($a,$b) use($i){ $sa=(ohd_info($a->ID)['short']===$i['short']?2:0)+(ohd_info($a->ID)['type']===$i['type']?1:0); $sb=(ohd_info($b->ID)['short']===$i['short']?2:0)+(ohd_info($b->ID)['type']===$i['type']?1:0); return $sb<=>$sa ?: strcmp($b->post_date,$a->post_date); });
  if($cand){ $li=''; foreach(array_slice($cand,0,5) as $p){ $pi=ohd_info($p->ID); $li.='<li><a href="'.esc_url(get_permalink($p)).'"><span class="ohb ohb-type">'.esc_html($pi['label']).'</span> '.esc_html(get_the_title($p)).'</a></li>'; }
    $html.='<div class="ohd-latest"><h3>Related Updates</h3><ul>'.$li.'</ul></div>'; }
  $sb=$b1[1]?$b1:$b2; if($sb[1] && !$isClosed) $html.='<div class="ohd-sticky"><span>'.esc_html($i['status']).'</span><a href="'.esc_url($sb[1]).'" target="_blank" rel="noopener noreferrer">'.esc_html($sb[0]).'</a></div>';
  return $html;
}, 20);
add_action('wp_head', function(){ if(!is_singular('post')) return; ?>
<style id="ohd-hero-css">
body.single-post,body.single-post .site,body.single-post .content-bg{background:var(--oh-bg)!important}
.single-post .entry-content-wrap{background:#fff;border-radius:14px;box-shadow:0 2px 14px rgba(15,23,42,.05)}
.single-post .entry-content{font-family:Inter,'Noto Sans','Noto Sans Devanagari',system-ui,sans-serif;font-size:16px;color:var(--oh-text)}
.ohd-hero-card{background:#fff;border:1px solid var(--oh-line);border-left:5px solid var(--oh-navy);border-radius:14px;padding:16px;margin:0 0 22px;box-shadow:0 4px 16px rgba(11,61,145,.07)}
.ohd-hero-card--closed{border-left-color:#9A6700;background:#FFFDF5}
.ohd-dl{margin:8px 0 0;font-size:16px;color:var(--oh-text)}.ohd-dl b{color:var(--oh-orange)}
.ohd-warn{margin:8px 0 0;background:#FFF8C5;color:#7A4F01;border:1px solid #D29922;border-radius:10px;padding:10px 12px;font-weight:600;font-size:15px}
.ohd-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0 4px}
.ohd-tile{background:var(--oh-bg);border:1px solid var(--oh-line);border-radius:10px;padding:10px 12px;min-width:0}
.ohd-tile span{display:block;font-size:12px;color:var(--oh-muted);font-weight:600;text-transform:uppercase;letter-spacing:.25px}
.ohd-tile b{display:block;font-size:15px;color:var(--oh-navy);margin-top:3px;overflow-wrap:anywhere;line-height:1.35}
.ohd-btns{display:grid;grid-template-columns:1fr;gap:10px;margin:14px 0}
.ohd-btn{display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:10px;font-weight:700;font-size:16px;text-decoration:none!important;padding:0 16px;text-align:center}
.ohd-btn-main{background:var(--oh-green);color:#fff!important;box-shadow:0 4px 12px rgba(18,161,80,.25)}
.ohd-btn-archived{background:#57606a;color:#fff!important}
.ohd-btn-alt{background:#fff;color:var(--oh-navy)!important;border:1.5px solid var(--oh-navy)}
.ohd-vcard{background:#EEFBF3;border:1px solid #BCE5CD;border-radius:10px;padding:12px 14px}.ohd-vcard b{color:var(--oh-green)}
.ohd-vcard--closed{background:#FFF8E6;border-color:#E5C675}.ohd-vcard--closed b{color:#7A4F01}
.ohd-vcard ul{margin:6px 0 0;padding-left:18px;font-size:14px;color:var(--oh-text)}.ohd-vcard li{margin:2px 0}
.omnihub-govjob-notification .omnihub-verified-box,.omnihub-govjob-notification .omnihub-quick-dates,.omnihub-govjob-notification .omnihub-applications-closed{display:none!important}
.omnihub-govjob-notification table{display:table!important;width:100%!important;table-layout:auto}.omnihub-govjob-notification td,.omnihub-govjob-notification th{overflow-wrap:anywhere}
.single-post #comments,.single-post .comments-area{display:none!important}
.ohd-na{color:var(--oh-muted);font-style:italic}
.ohd-latest{margin:24px 0 10px;background:#fff;border:1px solid var(--oh-line);border-radius:12px;overflow:hidden}
.ohd-latest h3{margin:0!important;padding:12px 16px;border-bottom:1px solid var(--oh-line);color:var(--oh-navy)!important;font-size:18px;background:#F8FAFC}
.ohd-latest ul{list-style:none;margin:0;padding:0}.ohd-latest li{border-bottom:1px solid #EEF2F6;margin:0}.ohd-latest li:last-child{border:0}
.ohd-latest a{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 16px;color:var(--oh-text)!important;text-decoration:none!important;font-weight:600;line-height:1.45;font-size:15px}
.ohd-latest a:hover{background:#F8FAFC;color:var(--oh-navy)!important}
.ohd-sticky{display:none}
@media(max-width:768px){.ohd-sticky{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:999;background:#fff;border-top:1px solid var(--oh-line);padding:8px 14px;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 -4px 16px rgba(15,23,42,.08)}
.ohd-sticky span{font-weight:700;color:var(--oh-navy);font-size:14px}.ohd-sticky a{min-height:44px;display:flex;align-items:center;background:var(--oh-green);color:#fff!important;font-weight:700;padding:0 16px;border-radius:10px;text-decoration:none!important}
body.single-post{padding-bottom:68px}.single-post .entry-content-wrap{padding:16px!important}}
.single-post .article-post-thumbnail,.single-post .entry-related,.single-post .yarpp,.single-post .yarpp-related,.single-post [class*="yarpp-thumbnails"]{display:none!important}
.single-post h1.entry-title{font-size:clamp(22px,5vw,30px)!important;line-height:1.3;color:var(--oh-text)!important}
.single-post .content-container.site-container{max-width:860px!important}
.omnihub-govjob-notification h2{border-left:4px solid var(--oh-orange)!important;color:var(--oh-navy)!important;font-size:20px!important;margin:26px 0 12px!important;padding:2px 0 2px 10px!important;background:none!important;border-radius:0!important}
.omnihub-govjob-notification tbody th{width:36%!important}
.site-bottom-footer-inner-wrap{grid-template-columns:1fr!important;text-align:center;gap:10px!important}.site-bottom-footer-inner-wrap .footer-navigation ul{justify-content:center}
@media(min-width:769px){.ohd-btns{grid-template-columns:1fr 1fr}.ohd-tiles{grid-template-columns:repeat(4,1fr)}}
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
  $card=function($p,$mode='job'){ $i=ohd_info($p->ID); $u=esc_url(get_permalink($p));
    $meta=array(); if($mode==='job'){ if($i['vac'] && stripos($i['vac'],'nahi')===false) $meta[]=esc_html($i['vac']).' Vacancies'; if($i['key']) $meta[]=esc_html(ucfirst($i['keylbl'])).': <b class="oh-dl">'.esc_html(ohd_fmt($i['key'])).'</b>'; if($i['days']!==null && $i['days']>=0) $meta[]=($i['days']==0?'Aaj last din!':esc_html($i['days']).' din bache'); }
    else { $meta[]=esc_html($i['short']); $meta[]=esc_html(get_the_date('d M Y',$p)); }
    return '<div class="oh-card"><div>'.ohd_badges($i,$mode==='job').'</div><a class="oh-ct" href="'.$u.'">'.esc_html(get_the_title($p)).'</a><p class="oh-cm">'.implode(' &middot; ',$meta).'</p>'.($mode==='job'?'<a class="oh-cb" href="'.$u.'">View Details &rarr;</a>':'').'</div>'; };
  $o='<div class="ohd4">';
  $o.='<section class="oh4-hero"><p class="oh4-trust">&#10003; Official PDF se Verified &middot; Zero Clickbait &middot; Direct Govt Links</p><h1>Verified Government Jobs, Results &amp; Admit Cards</h1><p class="oh4-hi">Sarkari Naukri, Result, Answer Key aur Admit Card — official notification page-number proof ke saath</p><form role="search" action="'.esc_url(home_url('/')).'" class="oh4-search"><input name="s" aria-label="Search" placeholder="SSC, BPSC, BSSC, Bihar, Result, Answer Key khojein..."><button type="submit">Search</button></form></section>';
  $o.='<div class="oh4-strip"><div><b>Official PDFs</b><small>Direct .gov.in / .nic.in links</small></div><div><b>No Guessing</b><small>Jo PDF me nahi, wo blank</small></div><div><b>Mobile Fast</b><small>Clean, clutter-free layout</small></div><div><b>Date Alerts</b><small>Live Closed &amp; Closing Soon tags</small></div></div>';
  // Show only existing categories with posts (plus core evergreen sections) — no dead empty chips.
  $cats=array(
    array('Latest Jobs','latest-jobs',false),
    array('Result','result',true),
    array('Answer Key','answer-key',true),
    array('Admit Card','admit-card',false),
    array('Bihar Jobs','bihar-jobs',true),
    array('SSC','staff-selection-commission',true),
    array('NIT Patna','nit-patna',true),
  );
  $o.='<nav class="oh4-cats" aria-label="Categories">';
  foreach($cats as $c){
    $term=get_category_by_slug($c[1]);
    if(!$term) continue;
    if($term->count===0 && !$c[2]) continue;
    $cnt=$term->count>0 ? ' <small>('.(int)$term->count.')</small>' : '';
    $o.='<a href="'.esc_url(get_category_link($term)).'">'.esc_html($c[0]).$cnt.'</a>';
  }
  $o.='</nav>';
  $near=array_filter($active,function($p){ $d=ohd_info($p->ID)['days']; return $d!==null && $d<=15; });
  if($near){ $o.='<section class="oh4-sec"><h2>&#9200; Last Date Nazdeek</h2>'; foreach(array_slice($near,0,4) as $p) $o.=$card($p); $o.='</section>'; }
  if($active){
    $o.='<section class="oh4-sec"><div class="oh4-sh"><h2>Latest Verified Jobs</h2>'.($cl('latest-jobs')?'<a href="'.esc_url($cl('latest-jobs')).'">View all</a>':'').'</div>';
    foreach(array_slice($active,0,6) as $p) $o.=$card($p);
    $o.='</section>';
  } else {
    $o.='<section class="oh4-sec"><div class="oh4-sh"><h2>Recent Verified Updates</h2>'.($cl('result')?'<a href="'.esc_url($cl('result')).'">All Results</a>':'').'</div>';
    $o.='<p class="oh4-empty">Nayi active bhartiyaan verify hote hi upar dikhengi. Abhi ke taaza official Results aur Answer Keys:</p>';
    $recent=array_slice($all,0,6);
    foreach($recent as $p) $o.=$card($p,'exam');
    $o.='</section>';
  }
  $o.='<section class="oh4-sec"><h2>Exam Updates</h2><div class="oh4-three">';
  foreach(array(array('Result','result','result'),array('Answer Key','answer','answer-key'),array('Admit Card','admit','admit-card')) as $s){
    if(!$by[$s[1]]) continue;
    $o.='<div class="oh4-col"><div class="oh4-sh"><h3>'.$s[0].'</h3>'.($cl($s[2])?'<a href="'.esc_url($cl($s[2])).'">View all</a>':'').'</div>';
    foreach(array_slice($by[$s[1]],0,4) as $p) $o.=$card($p,'exam');
    $o.='</div>';
  }
  $o.='</div></section>';
  $o.='<section class="oh4-sec"><h2>State &amp; Organization Focus</h2><div class="oh4-two">';
  foreach(array(
    array('Bihar Jobs','bihar-jobs','BPSC · BSSC · BTSC · CSBC · District Courts · NIT Patna'),
    array('SSC Updates','staff-selection-commission','CGL · CHSL · Steno · GD · Delhi Police Results &amp; Answer Keys')
  ) as $s){
    $term=get_category_by_slug($s[1]); if(!$term) continue;
    $o.='<a class="oh4-st" href="'.esc_url(get_category_link($term)).'"><b>'.esc_html($s[0]).'</b><small>'.esc_html($s[2]).'</small><span>View '.(int)$term->count.' Verified Updates &rsaquo;</span></a>';
  }
  $o.='</div></section>';
  $exp=array_merge($by['walkin'],$by['job']); $exp=array_filter($exp,function($p){ return in_array(ohd_info($p->ID)['cls'],array('red','yellow')); });
  if($exp){ $o.='<section class="oh4-sec"><h2>Closed / Archive</h2>'; foreach(array_slice($exp,0,4) as $p){ $i=ohd_info($p->ID); $o.='<a class="oh4-arch" href="'.esc_url(get_permalink($p)).'"><span class="ohb ohb-'.$i['cls'].'">'.esc_html($i['status']).'</span> '.esc_html(get_the_title($p)).'</a>'; } $o.='</section>'; }
  $o.='<section class="oh4-sec"><h2>Free Tools</h2><div class="oh4-tools">';
  foreach(array(array('Age Calculator','age-calculator','Apni exact umr kisi bhi cut-off date par check karein'),array('Corrections / Report Error','corrections','Kisi bhi post me galti dikhe to turant batayein')) as $t){ $pg=get_page_by_path($t[1]); if($pg) $o.='<a href="'.esc_url(get_permalink($pg)).'"><b>'.esc_html($t[0]).'</b><small>'.esc_html($t[2]).'</small></a>'; }
  $o.='</div></section>';
  $o.='<section class="oh4-trustbox"><h2>Hum kaise verify karte hain</h2><p>Har update official website ya notification PDF se banayi jaati hai. Har critical fact ke saath PDF page number diya jaata hai aur Last verified date dikhai jaati hai. Jo detail notice me nahi hoti, use hum anuman se nahi bharte.</p><div class="oh4-flinks">';
  foreach(array('about'=>'About','editorial-policy'=>'Editorial Policy','corrections'=>'Corrections','disclaimer'=>'Disclaimer','privacy-policy'=>'Privacy Policy','contact'=>'Contact') as $s=>$l){ $pg=get_page_by_path($s); if($pg) $o.='<a href="'.esc_url(get_permalink($pg)).'">'.$l.'</a>'; }
  $o.='</div></section>';
  $agePg = get_page_by_path('age-calculator');
  $nav=array(array('Home',home_url('/')),array('Result',$cl('result')),array('Answer Key',$cl('answer-key')),array('Bihar',$cl('bihar-jobs')),array('Tools',$agePg?get_permalink($agePg):''));
  $o.='<nav class="oh4-nav" aria-label="Quick">'; foreach($nav as $n) if($n[1]) $o.='<a href="'.esc_url($n[1]).'"'.($n[0]=='Home'?' class="on"':'').'>'.esc_html($n[0]).'</a>'; $o.='</nav>';
  return $o.'</div>';
});
add_action('wp_head', function(){ if(!is_front_page()) return; ?>
<style id="ohd4-css">
.home .entry-content>*:not(.ohd4){display:none!important}.home .entry-hero,.home .entry-header{display:none!important}
body.home,body.home .site,body.home .content-bg{background:var(--oh-bg)!important}
.ohd4{max-width:1120px;margin:0 auto;padding:0 0 72px;font-family:Inter,'Noto Sans','Noto Sans Devanagari',system-ui,sans-serif;color:var(--oh-text);font-size:16px}
.oh4-hero{background:radial-gradient(900px 320px at 85% -20%,#1f5fd1 0,transparent 65%),linear-gradient(135deg,#072a66,#0B3D91);color:#fff;border-radius:16px;padding:24px 18px;margin:12px 0;box-shadow:0 12px 28px rgba(11,61,145,.18)}
.oh4-trust{display:inline-block;background:rgba(18,161,80,.95);color:#fff;font-weight:700;font-size:12.5px;padding:6px 12px;border-radius:999px;margin:0 0 12px}
.oh4-hero h1{color:#fff!important;font-size:clamp(22px,5vw,34px)!important;line-height:1.22!important;margin:0 0 8px!important;font-weight:800}
.oh4-hi{color:#dbe6ff;margin:0 0 16px;font-size:15px}
.oh4-search{display:flex;gap:8px;background:#fff;border-radius:12px;padding:6px;box-shadow:0 8px 24px rgba(0,0,0,.18)}
.oh4-search input{flex:1;min-width:0;border:0!important;box-shadow:none!important;font-size:16px!important;padding:10px 12px!important;background:transparent!important;color:var(--oh-text)}
.oh4-search button{min-height:44px;background:var(--oh-orange);color:#fff;border:0;border-radius:10px;padding:0 20px;font-weight:700;font-size:15px;cursor:pointer}
.oh4-strip{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:12px 0}
.oh4-strip>div{background:#fff;border:1px solid var(--oh-line);border-left:4px solid var(--oh-green);border-radius:12px;padding:10px 12px}
.oh4-strip b{display:block;font-size:13.5px;color:var(--oh-navy)}.oh4-strip small{color:var(--oh-muted);font-size:12px}
.oh4-cats{display:flex;gap:8px;overflow-x:auto;padding:4px 0 8px;scrollbar-width:none}.oh4-cats::-webkit-scrollbar{display:none}
.oh4-cats a{flex:0 0 auto;min-height:40px;display:flex;align-items:center;gap:4px;background:#fff;border:1px solid var(--oh-line);color:var(--oh-navy)!important;font-weight:600;font-size:14px;padding:0 14px;border-radius:999px;text-decoration:none!important;white-space:nowrap}
.oh4-cats a small{color:var(--oh-muted);font-weight:500}
.oh4-cats a:hover{border-color:var(--oh-orange);color:var(--oh-orange)!important}
.oh4-sec{margin:20px 0}.oh4-sec h2,.oh4-col h3{font-size:20px!important;margin:0 0 10px!important;color:var(--oh-navy)!important}.oh4-col h3{font-size:17px!important}
.oh4-sh{display:flex;justify-content:space-between;align-items:baseline;gap:10px}.oh4-sh a{color:var(--oh-navy)!important;font-weight:600;font-size:14px}
.oh-card{background:#fff;border:1px solid var(--oh-line);border-radius:12px;padding:14px;margin:0 0 10px;box-shadow:0 2px 8px rgba(15,23,42,.04);transition:.15s}
.oh-card:hover{border-color:#93B4EA;transform:translateY(-1px)}
.oh-ct{display:block;font-weight:700;font-size:15.5px;line-height:1.4;color:var(--oh-text)!important;text-decoration:none!important;margin:3px 0 4px}
.oh-ct:hover{color:var(--oh-navy)!important}
.oh-cm{margin:0;color:var(--oh-muted);font-size:13.5px}.oh-dl{color:var(--oh-orange)}
.oh-cb{display:inline-flex;align-items:center;min-height:42px;margin-top:10px;background:var(--oh-navy);color:#fff!important;font-weight:700;padding:0 18px;border-radius:10px;text-decoration:none!important;font-size:14px}
.oh4-empty{background:#fff;border:1px dashed var(--oh-line);border-radius:12px;padding:12px 14px;color:var(--oh-muted);margin:0 0 12px;font-size:14.5px}
.oh4-two,.oh4-tools{display:grid;grid-template-columns:1fr;gap:10px}.oh4-three{display:grid;grid-template-columns:1fr;gap:14px}
.oh4-st,.oh4-tools a{display:block;background:#fff;border:1px solid var(--oh-line);border-radius:12px;padding:15px;text-decoration:none!important;color:var(--oh-text)!important}
.oh4-st b,.oh4-tools b{display:block;font-size:17px;color:var(--oh-navy)}.oh4-st small,.oh4-tools small{display:block;color:var(--oh-muted);font-size:13.5px;margin:4px 0}.oh4-st span{color:var(--oh-green);font-weight:700;font-size:13.5px}
.oh4-arch{display:block;background:#fff;border:1px solid var(--oh-line);border-radius:12px;padding:12px 14px;margin:0 0 8px;color:var(--oh-muted)!important;text-decoration:none!important;font-size:14.5px}
.oh4-trustbox{background:#fff;border:1px solid var(--oh-line);border-radius:12px;padding:18px;margin:20px 0}.oh4-trustbox h2{font-size:18px!important;margin:0 0 6px!important;color:var(--oh-navy)!important}.oh4-trustbox p{font-size:14.5px;color:var(--oh-muted);margin:0 0 10px}
.oh4-flinks{display:flex;flex-wrap:wrap;gap:8px 16px}.oh4-flinks a{color:var(--oh-navy)!important;font-weight:600;font-size:14px}
.oh4-nav{position:fixed;left:0;right:0;bottom:0;z-index:999;background:#fff;border-top:1px solid var(--oh-line);display:flex;box-shadow:0 -4px 14px rgba(15,23,42,.08)}
.oh4-nav a{flex:1;min-height:52px;display:flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:600;color:var(--oh-muted)!important;text-decoration:none!important}.oh4-nav a.on{color:var(--oh-navy)!important;box-shadow:inset 0 3px 0 var(--oh-navy)}
@media(min-width:768px){.oh4-strip{grid-template-columns:repeat(4,1fr)}.oh4-two,.oh4-tools{grid-template-columns:1fr 1fr}.oh4-three{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}.oh4-hero{padding:34px 28px}}
@media(min-width:900px){.oh4-nav{display:none}.ohd4{padding-bottom:24px}}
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
  $labels=array('job'=>'Government Job','walkin'=>'Walk-in Recruitment','result'=>'Result','answer'=>'Answer Key','admit'=>'Admit Card','notice'=>'Official Notice');
  $today=current_time('Y-m-d'); $key=null; $keylbl=''; $st='Official Update'; $cls='blue';
  if($type==='answer'){ $w=$txt('Objection Window'); $end=ohd_date($w); $closed=$txt('Objection Status')!=='' || ($end && $end<$today); $st=$closed?'Objection Closed':'Objection Open'; $cls=$closed?'gray':'green'; $key=$end; $keylbl='Objection last date'; }
  elseif($type==='result'){ $st='Result Out'; $cls='blue'; }
  elseif($type==='admit'){ $st='Admit Card Out'; $cls='blue'; }
  elseif($type==='walkin'){ $key=ohd_date($txt('Interview Date')) ?: ohd_date($title); $keylbl='Interview date'; }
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
  if (stripos($advt, 'refer official') !== false || stripos($advt, 'not specified') !== false) $advt = '';
  $pdf=$href('Official Notification PDF') ?: $href('Archived Notification PDF');
  $cache[$pid]=array('type'=>$type,'label'=>$labels[$type],'status'=>$st,'cls'=>$cls,'key'=>$key,'keylbl'=>$keylbl,'days'=>$days,'active'=>in_array($cls,array('green','orange')) && in_array($type,array('job','walkin')),
    'org'=>$org,'short'=>$short,'pdf'=>$pdf,'apply'=>$href('Apply Online'),'site'=>$href('Official Website'),'advt'=>$advt,
    'vac'=>$vac,'qual'=>$txt('Qualification'),'rows'=>$rows);
  return $cache[$pid];
}
function ohd_fmt($ymd){ return $ymd?date_i18n('d M Y',strtotime($ymd)):''; }
function ohd_badges($i,$verified=true){ return (stripos($i['status'],$i['label'])===false?'<span class="ohb ohb-type">'.esc_html($i['label']).'</span>':'').'<span class="ohb ohb-'.$i['cls'].'">'.esc_html($i['status']).'</span>'.($verified?'<span class="ohb ohb-ver">&#10003; Verified</span>':''); }
}
add_filter('comments_open',function($o,$id){ return get_post_type($id)==='post'?false:$o; },10,2);
add_action('wp_head',function(){ ?>
<style id="ohd-core-css">
:root{--oh-navy:#0B3D91;--oh-green:#12A150;--oh-orange:#FF7A00;--oh-red:#C94141;--oh-bg:#F5F8FC;--oh-text:#0F172A;--oh-muted:#5B6B7C;--oh-line:#E2E8F0}
.ohb{display:inline-block;font-size:12px;font-weight:700;line-height:1;padding:6px 10px;border-radius:999px;margin:0 6px 6px 0;white-space:nowrap}
.ohb-type{background:#EEF4FF;color:var(--oh-navy)}.ohb-ver{background:#E6F7EE;color:var(--oh-green)}
.ohb-green{background:var(--oh-green);color:#fff}.ohb-orange{background:var(--oh-orange);color:#fff}.ohb-red{background:var(--oh-red);color:#fff}
.ohb-gray{background:#64748B;color:#fff}.ohb-blue{background:#0B3D91;color:#fff}.ohb-yellow{background:#F3C84B;color:#3A2E00}
</style>
<?php },5);
PHP;

$updates = array(
    7  => $snippet_7,
    8  => $snippet_8,
    9  => $snippet_9,
    10 => $snippet_10,
    11 => $snippet_11,
);

// Syntax check every snippet before touching the DB.
foreach ($updates as $id => $code) {
    $tmp = tempnam(sys_get_temp_dir(), 'ohd_snip_');
    file_put_contents($tmp, "<?php\n" . $code . "\n");
    $out = array();
    $ret = 0;
    exec('php -l ' . escapeshellarg($tmp) . ' 2>&1', $out, $ret);
    unlink($tmp);
    if ($ret !== 0) {
        fwrite(STDERR, "SYNTAX_ERROR snippet #{$id}: " . implode("\n", $out) . "\n");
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

// Fix broken OCR title on Draft #1981 (keep as draft so owner reviews before publishing).
$p1981 = get_post(1981);
if ($p1981 && $p1981->post_status === 'draft' && stripos($p1981->post_title, 'guidelines and orders') !== false) {
    wp_update_post(array(
        'ID'         => 1981,
        'post_title' => 'Civil Court Kaimur (Bhabua): Evening Court Support Staff Recruitment 2026',
    ));
    echo "CLEANED draft #1981 title\n";
}

// Clear Code Snippets transient cache if present + flush WP cache.
delete_transient('code_snippets_active_snippets');
wp_cache_flush();
echo "UPGRADE_SNIPPETS: OK\n";
