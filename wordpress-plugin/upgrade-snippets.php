<?php
/**
 * Safe WP-CLI upgrade script for OmniHub Daily v5 (Code Snippets #7-#11).
 *
 * - Backs up current snippets #7-#11 to $HOME/.omnihub-snippets-v5-backup-<timestamp>.json first
 * - Uses native PHP token_get_all(..., TOKEN_PARSE) (Hostinger disables exec())
 * - Delivers an unmistakable modern v5 UI redesign:
 *     * Homepage: 3-column instant-scan board (Latest Jobs / Result / Answer Key), zero duplicate feed,
 *       modern mesh hero with integrated quick-filter pills, clean 4-col trust bar below hero,
 *       2-column Bihar/SSC spotlight + Archive row, gradient Age Calculator CTA card
 *     * Single Post: flat editorial canvas (no nested box-inside-box clutter), symmetric auto-fit
 *       quick-fact tiles, fixed Related Updates CSS grid (pills never wrap above titles),
 *       styled Official Links header, crisp WhatsApp/Telegram share bar, clean archived state
 *     * Brand tokens: unified deep-navy #0B2D6B, royal #1D4ED8, emerald #059669, violet #6D28D9, orange #F97316
 */

if (!defined('ABSPATH')) {
    exit("Run via wp eval-file\n");
}

global $wpdb;
$table = $wpdb->prefix . 'snippets';
$backup_rows = $wpdb->get_results("SELECT id, name, scope, active, code FROM {$table} WHERE id IN (7,8,9,10,11) ORDER BY id ASC", ARRAY_A);
if (empty($backup_rows)) {
    fwrite(STDERR, "ERROR: snippets #7-#11 not found\n");
    exit(1);
}
$home = getenv('HOME') ?: '/tmp';
$backup_file = $home . '/.omnihub-snippets-v5-backup-' . gmdate('Ymd-His') . '.json';
file_put_contents($backup_file, wp_json_encode($backup_rows, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
echo "BACKUP_SAVED={$backup_file} count=" . count($backup_rows) . "\n";

$snippet_7 = <<<'PHP'
add_action('wp_head', function(){ ?>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&family=Inter:wght@400;500;600;700&family=Noto+Sans+Devanagari:wght@400;600;700&display=swap" rel="stylesheet">
<style id="ohd-brand-styles">
:root{--oh-navy:#0B2D6B;--oh-navy-deep:#061A40;--oh-royal:#1D4ED8;--oh-orange:#F97316;--oh-green:#059669;--oh-violet:#6D28D9;--oh-red:#DC2626;--oh-bg:#F1F5F9;--oh-text:#0F172A;--oh-muted:#64748B;--oh-line:#E2E8F0}
body{font-family:'Inter','Noto Sans Devanagari',system-ui,sans-serif;background:var(--oh-bg)!important;color:var(--oh-text)}
h1,h2,h3,h4,.site-title{font-family:'Plus Jakarta Sans','Inter','Noto Sans Devanagari',sans-serif}
#masthead,.site-header-row-container-inner{background:#FFFFFF!important}
#masthead{border-top:3px solid var(--oh-orange);box-shadow:0 2px 16px rgba(6,26,64,.06);position:sticky;top:0;z-index:900}
.site-header-main-section-left .site-title{color:var(--oh-navy)!important;font-weight:800;font-size:20px;letter-spacing:-.3px}
.custom-logo-link img,.site-branding img.custom-logo,.site-logo img{max-height:42px!important;width:auto!important;height:auto!important;object-fit:contain}
.main-navigation .primary-menu-container>ul>li.menu-item>a{font-weight:600;color:#334155;padding-left:.7em!important;padding-right:.7em!important;font-size:14.5px;border-radius:8px;transition:all .15s}
.main-navigation .primary-menu-container>ul>li.menu-item>a:hover,.main-navigation .current-menu-item>a{color:var(--oh-royal)!important;background:#EFF6FF}
.site-header-main-section-right .main-navigation ul{flex-wrap:nowrap}
.site-footer{background:linear-gradient(180deg,#071E47,#04122B)!important;color:#CBD5E1!important;margin-top:36px}
.site-footer .site-info{font-size:0!important}
</style>
<?php });
PHP;

$snippet_8 = <<<'PHP'
add_action('wp_head', function(){ if(!is_singular('post')) return; ?>
<style id="ohd-post-design">
body.single-post,body.single-post .site,body.single-post .content-bg{background:#F1F5F9!important}
.single-post .content-container.site-container{max-width:900px!important}
.single-post .entry-content-wrap{background:#FFFFFF;border-radius:18px;padding:28px 30px!important;box-shadow:0 8px 30px rgba(6,26,64,.06);border:1px solid #E2E8F0}
.single-post h1.entry-title{font-family:'Plus Jakarta Sans','Inter','Noto Sans Devanagari',sans-serif;font-size:clamp(22px,4vw,31px)!important;line-height:1.25;letter-spacing:-.4px;color:#0F172A!important;margin:6px 0 18px!important}
.omnihub-govjob-notification{font-size:15.5px;line-height:1.7;color:#1E293B}
.omnihub-govjob-notification .omnihub-lead{font-size:16px;color:#334155;background:none!important;border:0!important;border-left:3px solid #1D4ED8!important;border-radius:0!important;padding:2px 0 2px 14px!important;margin:0 0 22px}
.omnihub-govjob-notification h2{font-family:'Plus Jakarta Sans','Inter','Noto Sans Devanagari',sans-serif;font-size:18.5px!important;font-weight:800!important;color:#0B2D6B!important;margin:28px 0 12px!important;padding:0 0 8px!important;border:0!important;border-bottom:2px solid #E2E8F0!important;display:flex;align-items:center;gap:8px}
.omnihub-govjob-notification h2::before{content:"";width:4px;height:18px;border-radius:2px;background:#F97316;display:inline-block}
.omnihub-govjob-notification table{width:100%!important;border-collapse:separate!important;border-spacing:0;border:1px solid #E2E8F0!important;border-radius:12px;overflow:hidden;margin:0 0 18px;background:#FFFFFF;display:table!important}
.omnihub-govjob-notification table th,.omnihub-govjob-notification table td{padding:11px 14px!important;border:0!important;border-bottom:1px solid #F1F5F9!important;text-align:left;vertical-align:top;overflow-wrap:anywhere}
.omnihub-govjob-notification thead th{background:#0B2D6B!important;color:#FFFFFF!important;font-size:13px;text-transform:uppercase;letter-spacing:.4px}
.omnihub-govjob-notification tbody th{width:34%;background:#F8FAFC;color:#0B2D6B;font-weight:600;font-size:14.5px}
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
.omnihub-govjob-notification details.omnihub-accordion summary{font-weight:700;color:#0B2D6B;cursor:pointer}
.ohd-share-bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:22px 0;padding:14px 16px;background:#F8FAFC;border-radius:12px;border:1px solid #E2E8F0}
.ohd-share-bar span{font-weight:700;font-size:14px;color:#0B2D6B;margin-right:2px}
.ohd-share-btn{display:inline-flex;align-items:center;min-height:38px;padding:0 16px;border-radius:999px;color:#FFFFFF!important;font-weight:700;font-size:13.5px;text-decoration:none!important}
.ohd-share-wa{background:#16A34A}.ohd-share-tg{background:#0284C7}
@media(max-width:640px){.single-post .entry-content-wrap{padding:18px 16px!important;border-radius:14px}.omnihub-govjob-notification tbody th{width:40%}}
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
      $b1=$isClosed ? array('View Archived Notice (Closed)',$i['pdf']) : array('Apply Now ↗',$i['apply']);
      $b2=array('Official Notification PDF',$isClosed?$i['site']:$i['pdf']);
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
  $verifiedDate = '';
  if (preg_match('#Last verified:\s*</strong>\s*([^<]+)#i', $html, $vm)) $verifiedDate = trim(wp_strip_all_tags($vm[1]));
  if (!$verifiedDate) $verifiedDate = get_the_modified_date('d M Y') . ' (IST)';
  $metaLine = ($isClosed ? '&#9201; Archived Official Record' : '&#10003; Verified from Official Source')
    . ($i['org'] ? ' &middot; ' . esc_html($i['org']) : '')
    . ' &middot; Last verified: ' . esc_html($verifiedDate)
    . ($pages ? ' &middot; PDF p.' . esc_html(implode(', ', $pages)) : '');
  $ver='<div class="'.($isClosed?'ohd-vbar ohd-vbar--closed':'ohd-vbar').'">'.$metaLine.'</div>';
  $hero='<div class="ohd-hero-card'.($isClosed?' ohd-hero-card--closed':'').'"><div class="ohd-badges">'.ohd_badges($i, !$isClosed).'</div>'.$note.$tilesHtml.'<div class="ohd-btns">'.$btn($b1,$isClosed?'ohd-btn-archived':'ohd-btn-main').$btn($b2,'ohd-btn-alt').'</div>'.$ver.'</div>';
  $html=preg_replace('#(<article class="omnihub-govjob-notification"[^>]*>)#','$1'.str_replace('$','\$',$hero),$html,1);
  $html=preg_replace('#<tr>\s*<th>Official Notice Title</th>\s*<td>.*?</td>\s*</tr>#s','',$html);
  $html=preg_replace('#<td>\s*(Notice me (sankhya )?nahi di gayi|Not specified in (the )?(official )?notice)\s*</td>#i','<td class="ohd-na">Official PDF me spasht nahi diya gaya.</td>',$html);
  $lbl=array('result'=>'Check Result','answer'=>'Answer Key / Response Sheet','admit'=>'Download Admit Card','walkin'=>'','notice'=>'Official Link');
  if(isset($lbl[$i['type']])){ $html=$lbl[$i['type']]===''?preg_replace('#<tr>\s*<th>Apply Online</th>.*?</tr>#s','',$html):str_replace('<th>Apply Online</th>','<th>'.$lbl[$i['type']].'</th>',$html); }
  if($isClosed) {
    $html=preg_replace('#<tr>\s*<th>Apply Online</th>.*?</tr>#s','',$html);
    $html=preg_replace('#<tr>\s*<th>Official Notification PDF</th>\s*<td>\s*<a([^>]*)>[^<]*</a>\s*</td>\s*</tr>#is','<tr><th>Archived Notification PDF</th><td><a class="omnihub-pdf-archived"$1>View Archived Notice (Closed)</a></td></tr>',$html);
  }
  // Ensure Official Links table has a clean header row to match Source Verification table above it.
  $html=preg_replace('#(<table class="omnihub-links-table">\s*)(<tbody>)#i','$1<thead><tr><th>Link Type</th><th>Action</th></tr></thead>$2',$html,1);
  $shareUrl = rawurlencode(get_permalink($pid));
  $shareText = rawurlencode(get_the_title($pid) . ' — Official Verified Update on OmniHub Daily: ');
  $html .= '<div class="ohd-share-bar"><span>Share with friends:</span>'
    .'<a class="ohd-share-btn ohd-share-wa" href="https://wa.me/?text='.$shareText.$shareUrl.'" target="_blank" rel="noopener noreferrer">WhatsApp</a>'
    .'<a class="ohd-share-btn ohd-share-tg" href="https://t.me/share/url?url='.$shareUrl.'&text='.$shareText.'" target="_blank" rel="noopener noreferrer">Telegram</a>'
    .'</div>';
  // Related Updates: CSS grid keeps pill aligned left cleanly even on long titles.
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
.ohd-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px;margin:14px 0}
.ohd-tile{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;padding:12px 14px;min-width:0}
.ohd-tile span{display:block;font-size:11.5px;color:#64748B;font-weight:700;text-transform:uppercase;letter-spacing:.35px}
.ohd-tile b{display:block;font-size:15.5px;color:#0B2D6B;margin-top:4px;overflow-wrap:anywhere;line-height:1.3}
.ohd-btns{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0}
.ohd-btn{display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:10px;font-weight:700;font-size:15.5px;text-decoration:none!important;padding:0 16px;text-align:center;transition:transform .12s}
.ohd-btn:hover{transform:translateY(-1px)}
.ohd-btn-main{background:#059669;color:#FFFFFF!important;box-shadow:0 4px 14px rgba(5,150,105,.25)}
.ohd-btn-archived{background:#475569;color:#FFFFFF!important}
.ohd-btn-alt{background:#FFFFFF;color:#0B2D6B!important;border:1.5px solid #0B2D6B}
.ohd-vbar{background:#ECFDF5;color:#065F46;border:1px solid #A7F3D0;border-radius:10px;padding:9px 12px;font-size:13px;font-weight:600;line-height:1.45}
.ohd-vbar--closed{background:#FFFBEB;color:#92400E;border-color:#FCD34D}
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
.ohd-sticky span{font-weight:700;color:#0B2D6B;font-size:13.5px}.ohd-sticky a{min-height:42px;display:flex;align-items:center;background:#059669;color:#FFFFFF!important;font-weight:700;padding:0 16px;border-radius:10px;text-decoration:none!important;font-size:14px}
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
  $row=function($p,$showDate=true){
    $i=ohd_info($p->ID); $u=esc_url(get_permalink($p));
    $sub = esc_html($i['short']) . ($showDate ? ' &middot; ' . esc_html(get_the_date('d M Y',$p)) : '');
    if ($i['type']==='job' && $i['key']) $sub = 'Last date: <b>'.esc_html(ohd_fmt($i['key'])).'</b>';
    $dot = ($i['cls']==='green') ? '#059669' : (($i['cls']==='orange') ? '#F97316' : (($i['cls']==='red') ? '#DC2626' : (($i['cls']==='gray') ? '#64748B' : '#1D4ED8')));
    return '<a class="oh5-row" href="'.$u.'"><span class="oh5-dot" style="background:'.$dot.'"></span><span class="oh5-rt"><b>'.esc_html(get_the_title($p)).'</b><small>'.$sub.' &middot; '.esc_html($i['status']).'</small></span><span class="oh5-arr">&rsaquo;</span></a>';
  };
  $o='<div class="ohd5">';
  // 1. Modern Hero Banner with integrated quick pills (no awkward overlapping boxes)
  $o.='<section class="oh5-hero">';
  $o.='<div class="oh5-pill"><i class="oh5-pulse"></i> Official PDF Verified Portal &middot; '.esc_html(gmdate('Y')).'</div>';
  $o.='<h1>India&rsquo;s Cleanest <span>Sarkari Job</span>, Result &amp; Admit Card Hub</h1>';
  $o.='<p class="oh5-sub">Har update direct .gov.in aur .nic.in PDF se verify &mdash; page-number proof, exact deadline alerts aur zero clickbait.</p>';
  $o.='<form role="search" action="'.esc_url(home_url('/')).'" class="oh5-search"><input name="s" aria-label="Search" placeholder="SSC, BPSC, BSSC, Bihar, Result, Answer Key search karein..."><button type="submit">Search</button></form>';
  $chips=array(array('Result','result'),array('Answer Key','answer-key'),array('Bihar Jobs','bihar-jobs'),array('SSC','staff-selection-commission'));
  $o.='<div class="oh5-chips">';
  foreach($chips as $c){ $t=get_category_by_slug($c[1]); if($t) $o.='<a href="'.esc_url(get_category_link($t)).'">'.esc_html($c[0]).' <span>'.(int)$t->count.'</span></a>'; }
  $agePg=get_page_by_path('age-calculator');
  if($agePg) $o.='<a class="oh5-chip-alt" href="'.esc_url(get_permalink($agePg)).'">&#9889; Age Calculator</a>';
  $o.='</div></section>';

  // 2. Clean 4-column Trust Strip below hero (no overlap!)
  $o.='<div class="oh5-trust">'
    .'<div><b>Direct Govt PDFs</b><small>Official .gov.in / .nic.in links</small></div>'
    .'<div><b>Page-Number Proof</b><small>Har fact ka exact PDF page</small></div>'
    .'<div><b>Zero Guesswork</b><small>Jo notice me nahi, wo blank</small></div>'
    .'<div><b>Live Expiry Alerts</b><small>Closed notices clearly flagged</small></div>'
    .'</div>';

  // 3. Signature 3-Column Instant-Scan Board (ZERO duplicate posts!)
  $o.='<section class="oh5-sec"><div class="oh5-boards">';
  // Col 1: Latest Verified Jobs
  $o.='<div class="oh5-board oh5-b-jobs"><div class="oh5-bh"><h2>Latest Jobs</h2>'.($cl('latest-jobs')?'<a href="'.esc_url($cl('latest-jobs')).'">View all</a>':'').'</div><div class="oh5-bl">';
  if($active){ foreach(array_slice($active,0,6) as $p) $o.=$row($p,false); }
  else {
    $o.='<div class="oh5-empty-col"><b>Nayi active bhartiyaan queue me hain</b><p>Sirf official PDF verify hone ke baad hi jobs yahan dikhti hain.</p>';
    if($cl('bihar-jobs')) $o.='<a href="'.esc_url($cl('bihar-jobs')).'">Bihar Updates Dekhein &rarr;</a>';
    $o.='</div>';
  }
  $o.='</div></div>';
  // Col 2: Result Out
  $o.='<div class="oh5-board oh5-b-res"><div class="oh5-bh"><h2>Result Out</h2>'.($cl('result')?'<a href="'.esc_url($cl('result')).'">View all</a>':'').'</div><div class="oh5-bl">';
  if($by['result']){ foreach(array_slice($by['result'],0,6) as $p) $o.=$row($p); } else $o.='<div class="oh5-empty-col"><p>Abhi naya result update nahi hai.</p></div>';
  $o.='</div></div>';
  // Col 3: Answer Key
  $o.='<div class="oh5-board oh5-b-key"><div class="oh5-bh"><h2>Answer Key</h2>'.($cl('answer-key')?'<a href="'.esc_url($cl('answer-key')).'">View all</a>':'').'</div><div class="oh5-bl">';
  if($by['answer']){ foreach(array_slice($by['answer'],0,6) as $p) $o.=$row($p); } else $o.='<div class="oh5-empty-col"><p>Abhi nayi answer key update nahi hai.</p></div>';
  $o.='</div></div>';
  $o.='</div></section>';

  // 4. 2-Column Spotlight: Organization/State Focus + Archived Records
  $o.='<section class="oh5-sec oh5-split">';
  $o.='<div class="oh5-panel"><h3>Browse by Focus</h3><div class="oh5-focus">';
  foreach(array(
    array('Bihar Jobs','bihar-jobs','BPSC · BSSC · BTSC · CSBC · Courts · NIT Patna','#059669'),
    array('SSC Updates','staff-selection-commission','CGL · CHSL · Steno · GD · Delhi Police','#1D4ED8'),
  ) as $f){
    $t=get_category_by_slug($f[1]); if(!$t) continue;
    $o.='<a class="oh5-fcard" style="border-left-color:'.$f[3].'" href="'.esc_url(get_category_link($t)).'"><b>'.esc_html($f[0]).'</b><small>'.esc_html($f[2]).'</small><span>'.(int)$t->count.' Verified Updates &rarr;</span></a>';
  }
  $o.='</div></div>';
  $exp=array_filter(array_merge($by['walkin'],$by['job']),function($p){ return in_array(ohd_info($p->ID)['cls'],array('red','yellow')); });
  $o.='<div class="oh5-panel"><h3>Archived &amp; Tools</h3>';
  foreach(array_slice($exp,0,2) as $p){ $i=ohd_info($p->ID); $o.='<a class="oh5-arch" href="'.esc_url(get_permalink($p)).'"><span class="ohb ohb-red">'.esc_html($i['status']).'</span><span>'.esc_html(get_the_title($p)).'</span></a>'; }
  if($agePg) $o.='<a class="oh5-tool-cta" href="'.esc_url(get_permalink($agePg)).'"><div><b>&#9889; Free Sarkari Age Calculator</b><small>Cut-off date par exact saal, mahine aur din check karein</small></div><span>Open &rarr;</span></a>';
  $o.='</div></section>';

  // 5. Verification Promise Banner
  $edPg=get_page_by_path('editorial-policy'); $corPg=get_page_by_path('corrections');
  $o.='<section class="oh5-verify"><div><h3>Hum kaise verify karte hain?</h3><p>Har OmniHub Daily post official notification PDF se banayi jaati hai aur har key fact ke saath PDF page number diya jaata hai. Galti dikhe to hum turant sudhaarte hain.</p></div><div class="oh5-vlinks">'
    .($edPg?'<a href="'.esc_url(get_permalink($edPg)).'">Editorial Policy</a>':'')
    .($corPg?'<a class="alt" href="'.esc_url(get_permalink($corPg)).'">Report an Error</a>':'')
    .'</div></section>';

  // 6. Mobile Bottom Tab Bar
  $nav=array(array('Home',home_url('/'),true),array('Result',$cl('result'),false),array('Keys',$cl('answer-key'),false),array('Bihar',$cl('bihar-jobs'),false),array('Tools',$agePg?get_permalink($agePg):'',false));
  $o.='<nav class="oh5-mnav" aria-label="Quick">';
  foreach($nav as $n) if($n[1]) $o.='<a href="'.esc_url($n[1]).'"'.($n[2]?' class="on"':'').'>'.esc_html($n[0]).'</a>';
  $o.='</nav></div>';
  return $o;
});
add_action('wp_head', function(){ if(!is_front_page()) return; ?>
<style id="ohd5-css">
.home .entry-content>*:not(.ohd5){display:none!important}.home .entry-hero,.home .entry-header{display:none!important}
body.home .content-container.site-container{max-width:1200px!important;padding:0 18px!important}
.ohd5{max-width:1180px;margin:0 auto;padding:18px 0 40px;font-family:'Inter','Noto Sans Devanagari',system-ui,sans-serif;color:#0F172A}
.oh5-hero{position:relative;overflow:hidden;background:radial-gradient(650px 260px at 90% -10%,rgba(59,130,246,.45),transparent 70%),radial-gradient(500px 220px at 10% 110%,rgba(249,115,22,.22),transparent 70%),linear-gradient(135deg,#061A40 0%,#0B2D6B 55%,#13429A 100%);color:#FFFFFF;border-radius:22px;padding:42px 32px 36px;text-align:center;box-shadow:0 18px 42px rgba(6,26,64,.22)}
.oh5-pill{display:inline-flex;align-items:center;gap:8px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.22);padding:6px 14px;border-radius:999px;font-size:12.5px;font-weight:700;color:#E2E8F0;margin-bottom:14px}
.oh5-pulse{width:8px;height:8px;border-radius:50%;background:#34D399;box-shadow:0 0 0 4px rgba(52,211,153,.25);display:inline-block}
.oh5-hero h1{color:#FFFFFF!important;font-family:'Plus Jakarta Sans','Inter',sans-serif;font-size:clamp(26px,4.2vw,42px)!important;line-height:1.15!important;letter-spacing:-.6px;margin:0 auto 12px!important;max-width:780px;font-weight:800}
.oh5-hero h1 span{color:#FDBA74}
.oh5-sub{color:#CBD5E1;font-size:15.5px;max-width:640px;margin:0 auto 24px;line-height:1.55}
.oh5-search{display:flex;gap:8px;max-width:680px;margin:0 auto;background:#FFFFFF;border-radius:14px;padding:6px;box-shadow:0 12px 32px rgba(0,0,0,.28)}
.oh5-search input{flex:1;min-width:0;border:0!important;box-shadow:none!important;background:transparent!important;font-size:15.5px!important;padding:12px 14px!important;color:#0F172A}
.oh5-search button{background:#F97316;color:#FFFFFF;border:0;border-radius:10px;padding:0 24px;font-weight:700;font-size:15px;cursor:pointer;min-height:46px;transition:background .15s}
.oh5-search button:hover{background:#EA580C}
.oh5-chips{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:20px}
.oh5-chips a{display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.22);color:#FFFFFF!important;text-decoration:none!important;padding:7px 14px;border-radius:999px;font-size:13.5px;font-weight:600;transition:all .15s}
.oh5-chips a span{background:rgba(255,255,255,.2);padding:1px 7px;border-radius:999px;font-size:11.5px}
.oh5-chips a:hover{background:#FFFFFF;color:#0B2D6B!important}
.oh5-chip-alt{background:rgba(249,115,22,.9)!important;border-color:rgba(253,186,116,.5)!important}
.oh5-trust{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin:18px 0 26px}
.oh5-trust>div{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;padding:14px 16px;box-shadow:0 2px 10px rgba(15,23,42,.04);border-top:3px solid #059669}
.oh5-trust b{display:block;font-size:14px;color:#0B2D6B;margin-bottom:2px}.oh5-trust small{font-size:12.5px;color:#64748B}
.oh5-sec{margin:0 0 26px}
.oh5-boards{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;align-items:stretch}
.oh5-board{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;box-shadow:0 4px 18px rgba(15,23,42,.05);display:flex;flex-direction:column}
.oh5-bh{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;color:#FFFFFF}
.oh5-b-jobs .oh5-bh{background:linear-gradient(135deg,#047857,#059669)}
.oh5-b-res .oh5-bh{background:linear-gradient(135deg,#1E40AF,#1D4ED8)}
.oh5-b-key .oh5-bh{background:linear-gradient(135deg,#5B21B6,#6D28D9)}
.oh5-bh h2{color:#FFFFFF!important;font-size:17px!important;font-weight:800!important;margin:0!important}
.oh5-bh a{color:#FFFFFF!important;font-size:12.5px;font-weight:600;text-decoration:none!important;background:rgba(255,255,255,.18);padding:4px 10px;border-radius:999px}
.oh5-bl{padding:6px 0;flex:1}
.oh5-row{display:grid;grid-template-columns:10px 1fr auto;align-items:start;gap:10px;padding:13px 16px;border-bottom:1px solid #F1F5F9;text-decoration:none!important;transition:background .12s}
.oh5-row:last-child{border-bottom:0}.oh5-row:hover{background:#F8FAFC}
.oh5-dot{width:8px;height:8px;border-radius:50%;margin-top:7px}
.oh5-rt b{display:block;font-size:14px;line-height:1.4;color:#0F172A;font-weight:700}
.oh5-row:hover .oh5-rt b{color:#1D4ED8}
.oh5-rt small{display:block;font-size:12px;color:#64748B;margin-top:3px}
.oh5-arr{color:#94A3B8;font-size:18px;line-height:1.2}
.oh5-empty-col{padding:20px 18px;color:#475569;font-size:14px;line-height:1.55}
.oh5-empty-col b{display:block;color:#0B2D6B;margin-bottom:6px;font-size:14.5px}
.oh5-empty-col p{margin:0 0 12px;color:#64748B}
.oh5-empty-col a{display:inline-block;padding:8px 14px;border-radius:8px;background:#ECFDF5;color:#047857!important;font-weight:700;text-decoration:none!important;font-size:13px;border:1px solid #A7F3D0}
.oh5-split{display:grid;grid-template-columns:1.1fr 1fr;gap:18px}
.oh5-panel{background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;padding:20px;box-shadow:0 4px 16px rgba(15,23,42,.04)}
.oh5-panel h3{font-size:17px!important;color:#0B2D6B!important;font-weight:800!important;margin:0 0 14px!important}
.oh5-focus{display:grid;gap:12px}
.oh5-fcard{display:block;background:#F8FAFC;border:1px solid #E2E8F0;border-left:4px solid #059669;border-radius:12px;padding:14px 16px;text-decoration:none!important;transition:transform .12s}
.oh5-fcard:hover{transform:translateX(3px);background:#FFFFFF}
.oh5-fcard b{display:block;color:#0B2D6B;font-size:16px}.oh5-fcard small{display:block;color:#64748B;font-size:13px;margin:3px 0 6px}.oh5-fcard span{color:#059669;font-weight:700;font-size:13px}
.oh5-arch{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:10px;padding:10px 12px;border:1px solid #E2E8F0;border-radius:10px;margin-bottom:10px;text-decoration:none!important;color:#475569!important;font-size:13.5px;font-weight:600}
.oh5-arch .ohb{margin:0!important}
.oh5-tool-cta{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:8px;background:linear-gradient(135deg,#0B2D6B,#1D4ED8);color:#FFFFFF!important;border-radius:12px;padding:16px 18px;text-decoration:none!important;box-shadow:0 6px 18px rgba(29,78,216,.22)}
.oh5-tool-cta b{display:block;color:#FFFFFF;font-size:15.5px}.oh5-tool-cta small{display:block;color:#DBEAFE;font-size:12.5px;margin-top:2px}.oh5-tool-cta>span{font-weight:800;font-size:14px;background:#F97316;padding:7px 14px;border-radius:8px;white-space:nowrap}
.oh5-verify{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;background:#FFFFFF;border:1px solid #E2E8F0;border-left:5px solid #059669;border-radius:16px;padding:22px 24px}
.oh5-verify h3{margin:0 0 6px!important;font-size:18px!important;color:#0B2D6B!important}.oh5-verify p{margin:0;color:#475569;font-size:14.5px;max-width:680px}
.oh5-vlinks{display:flex;gap:10px;flex-wrap:wrap}
.oh5-vlinks a{padding:10px 18px;border-radius:10px;background:#0B2D6B;color:#FFFFFF!important;text-decoration:none!important;font-weight:700;font-size:14px}
.oh5-vlinks a.alt{background:#F1F5F9;color:#0B2D6B!important;border:1px solid #CBD5E1}
.oh5-mnav{display:none}
@media(max-width:960px){.oh5-boards{grid-template-columns:1fr}.oh5-trust{grid-template-columns:1fr 1fr}.oh5-split{grid-template-columns:1fr}}
@media(max-width:640px){.oh5-hero{padding:28px 18px 24px;border-radius:16px}.oh5-search{flex-direction:column}.oh5-search button{width:100%}.oh5-trust{grid-template-columns:1fr 1fr;gap:10px}.oh5-mnav{display:flex;position:fixed;left:0;right:0;bottom:0;z-index:999;background:#FFFFFF;border-top:1px solid #CBD5E1;box-shadow:0 -4px 16px rgba(15,23,42,.08)}.oh5-mnav a{flex:1;min-height:52px;display:flex;align-items:center;justify-content:center;font-size:12.5px;font-weight:700;color:#64748B!important;text-decoration:none!important}.oh5-mnav a.on{color:#0B2D6B!important;box-shadow:inset 0 3px 0 #F97316}.ohd5{padding-bottom:68px}}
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
.ohb{display:inline-flex;align-items:center;font-size:11.5px;font-weight:700;line-height:1;padding:5px 10px;border-radius:999px;margin:0 6px 6px 0;white-space:nowrap}
.ohb-type{background:#EFF6FF;color:#1D4ED8;border:1px solid #BFDBFE}.ohb-ver{background:#ECFDF5;color:#047857;border:1px solid #A7F3D0}
.ohb-green{background:#059669;color:#FFFFFF}.ohb-orange{background:#F97316;color:#FFFFFF}.ohb-red{background:#DC2626;color:#FFFFFF}
.ohb-gray{background:#64748B;color:#FFFFFF}.ohb-blue{background:#1D4ED8;color:#FFFFFF}.ohb-yellow{background:#F59E0B;color:#FFFFFF}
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
echo "UPGRADE_SNIPPETS_V5: OK\n";
