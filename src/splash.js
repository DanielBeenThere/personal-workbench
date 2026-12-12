const devices = ['mobile', 'desktop'];
const presets = {
 cool: {
  mobile: {name:'云上列车', url:'./assets/splash-cool-mobile.jpg'},
  desktop: {name:'海风铁道', url:'./assets/splash-cool-desktop.jpg'},
 },
 warm: {
  mobile: {name:'金光破晓', url:'./assets/splash-warm-mobile.jpg'},
  desktop: {name:'金光破晓', url:'./assets/splash-warm-desktop.jpg'},
 },
};
const labels = {mobile:'手机', desktop:'桌面'};
const mottoLimit = 120;
const maxImageLength = 320_000;
const entered = new Set();
const themeOf = settings => settings.appearance === 'warm' ? 'warm' : 'cool';
const sessionKey = owner => 'personal-workbench:splash-entered:' + owner;

function wallpaperChoice(value) {
 if (value === 'cool' || value === 'warm') return value;
 if (typeof value?.url === 'string' && value.url.length <= maxImageLength &&
     /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value.url)) return {url:value.url};
 return 'auto';
}

export function splashSettings(settings) {
 const saved = settings.splash;
 return {
  enabled:saved?.enabled === true,
  motto:typeof saved?.motto === 'string' ? saved.motto.slice(0,mottoLimit) : '先把重要的事\n往前推一步。',
  mobile:wallpaperChoice(saved?.mobile),
  desktop:wallpaperChoice(saved?.desktop),
 };
}

export function needsSplash(settings, owner) {
 if (!owner || settings.splash?.enabled !== true || entered.has(owner)) return false;
 try { return sessionStorage.getItem(sessionKey(owner)) !== '1'; }
 catch { return true; }
}

export function markSplashEntered(owner) {
 if (!owner) return;
 entered.add(owner);
 try { sessionStorage.setItem(sessionKey(owner),'1'); } catch { /* The current page can still continue. */ }
}

function wallpaper(choice, theme, device) {
 if (typeof choice === 'object') return {...choice, name:'自选图片', tone:'custom'};
 const tone = choice === 'auto' ? theme : choice;
 return {...presets[tone][device], tone};
}

export function splashScreen(h, draft, theme, device = 'auto', inline = false) {
 const mobile = wallpaper(draft.mobile,theme,'mobile');
 const desktop = wallpaper(draft.desktop,theme,'desktop');
 const current = device === 'desktop' ? desktop : mobile;
 const {esc,button} = h;
 const action = h.ui.splashPreview ? 'splash-close-preview' : 'splash-enter';
 return `<${inline?'div':'main'} class="splash-screen ${inline?'splash-inline':'splash-full'}" data-splash-device="${device}" data-mobile-tone="${mobile.tone}" data-desktop-tone="${desktop.tone}" ${inline?'':'aria-label="开屏画面"'}>
 <picture>${device==='auto'?`<source media="(min-width: 1024px)" srcset="${esc(desktop.url)}">`:''}<img class="splash-image" alt="" src="${esc(current.url)}"></picture>
 <div class="splash-wash" aria-hidden="true"></div>
 <p class="splash-motto" data-splash-motto ${draft.motto.trim()?'':'hidden'}>${esc(draft.motto)}</p>
 ${inline?'<span class="splash-entry" aria-hidden="true">进入工作台<span class="splash-arrow"></span></span>':
   button('进入工作台<span class="splash-arrow" aria-hidden="true"></span>',action,'splash-entry')}
 </${inline?'div':'main'}>`;
}

function pickerView(h, theme) {
 const {ui,button,toolbar,esc} = h;
 const {device,choice,pending} = ui.splashPicker;
 const label = labels[device];
 const recommendations = [theme, theme === 'cool' ? 'warm' : 'cool'];
 return toolbar('更换'+label+'壁纸','开屏画面')+`<div class="settings-stack splash-picker">
 <input id="splash-file" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" data-onchange="splash-file" hidden>
 ${button('从相册或文件选择','splash-choose-file','','aria-controls="splash-file"')}
 ${pending?'<p class="muted" role="status">正在处理图片…</p>':''}
 <section class="settings-card"><h2>推荐壁纸</h2><div class="splash-picker-options" data-device="${device}">
 ${recommendations.map(tone=>{
  const item = presets[tone][device];
  const selected = tone === choice || choice === 'auto' && tone === theme;
  return button(`<img src="${item.url}" alt=""><span>${item.name}</span>`,'splash-preset',selected?'selected':'',`data-value="${tone}" aria-pressed="${selected}"`);
 }).join('')}
 ${typeof choice==='object'?`<div class="splash-picked-file"><img alt="" src="${esc(choice.url)}"><span>自选图片</span></div>`:''}
 </div>${button('使用当前主题默认壁纸','splash-preset','text-button','data-value="auto"')}</section>
 ${button('使用此壁纸','splash-use-wallpaper','primary full',pending?'disabled':'')}
 </div>`;
}

export function splashSettingsView(h, settings) {
 const {ui,button,toolbar,area} = h;
 const theme = themeOf(settings);
 if (ui.section === 'splash-wallpaper' && ui.splashPicker) return pickerView(h,theme);
 const draft = ui.splashDraft ??= splashSettings(settings);
 const preview = ui.splashDevice ?? 'desktop';
 return toolbar('开屏画面','设置')+`<form class="settings-stack splash-settings" data-form="splash">
 <div class="splash-controls">
 <section class="settings-card">
 <label class="switch-row"><strong>启动时显示开屏</strong><input type="checkbox" name="enabled" role="switch" ${draft.enabled?'checked':''}></label>
 <p class="muted">开启后，每次新会话显示一次。</p>
 </section>
 <section class="settings-card">${area('座右铭','motto',draft.motto,`maxlength="${mottoLimit}" rows="3" placeholder="写一段提醒自己的话"`)}</section>
 <section class="settings-card"><h2>开屏壁纸</h2>
 ${devices.map(device=>{
  const selected = wallpaper(draft[device],theme,device);
  return `<div class="splash-wallpaper-row"><img src="${h.esc(selected.url)}" alt="" loading="lazy"><div><strong>${labels[device]} · ${device==='mobile'?'竖屏':'横屏'}</strong><p class="muted">${selected.name}</p></div>
  ${button('更换壁纸','splash-open-wallpapers','',`data-value="${device}" aria-label="更换${labels[device]}壁纸"`)}</div>`;
 }).join('')}</section>
 </div>
 <section class="settings-card splash-preview-card">
 <div class="splash-desktop-preview"><h2>${labels[preview]}开屏预览</h2>
 <div class="splash-preview-window">${splashScreen(h,draft,theme,preview,true)}</div></div>
 <div class="button-row">
 ${button(preview==='desktop'?'切换手机预览':'切换桌面预览','splash-toggle-device','splash-desktop-toggle')}
 ${button('预览开屏','splash-open-preview','splash-mobile-preview')}
 ${h.primary('保存')}
 </div></section>
 </form>`;
}

export function updateSplashDraft(input, ui) {
 if (input.form?.dataset.form !== 'splash' || !ui.splashDraft) return;
 if (input.name === 'enabled') ui.splashDraft.enabled = input.checked;
 if (input.name === 'motto') {
  ui.splashDraft.motto = input.value.slice(0,mottoLimit);
  const text = input.form.querySelector('[data-splash-motto]');
  if (text) {
   text.textContent = ui.splashDraft.motto;
   text.hidden = !ui.splashDraft.motto.trim();
  }
 }
}

async function readWallpaper(file) {
 if (file.size > 15_000_000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
  throw new Error('请选择 15 MB 以内的 JPG、PNG 或 WebP 图片。');
 }
 const src = URL.createObjectURL(file);
 try {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d',{alpha:false});
  const largestSide = Math.max(image.naturalWidth,image.naturalHeight);
  for (const limit of [1600,1200,850,600]) {
   const ratio = Math.min(1,limit/largestSide);
   canvas.width = Math.max(1,Math.round(image.naturalWidth*ratio));
   canvas.height = Math.max(1,Math.round(image.naturalHeight*ratio));
   context.fillStyle = '#f3f6fb';
   context.fillRect(0,0,canvas.width,canvas.height);
   context.drawImage(image,0,0,canvas.width,canvas.height);
   const url = canvas.toDataURL('image/jpeg',0.82);
   if (url.length <= maxImageLength) return {url};
  }
  throw new Error('图片太大。');
 } catch {
  throw new Error('无法读取这张壁纸，请换一张图片。');
 } finally {
  URL.revokeObjectURL(src);
 }
}

export async function splashAction(action,h,event) {
 const {ui,state,api,render,notify} = h;
 const control = event.target.closest('[data-action]') || event.target;
 const {value} = control.dataset;
 const picker = ui.splashPicker;
 switch (action) {
  case 'splash-enter':
   markSplashEntered(ui.splashOwner);render();return;
  case 'splash-open-preview':
   ui.splashPreview = true;render();return;
  case 'splash-close-preview':
   ui.splashPreview = false;render();return;
  case 'splash-toggle-device':
   ui.splashDevice = ui.splashDevice === 'mobile' ? 'desktop' : 'mobile';
   render();document.querySelector('[data-action="splash-toggle-device"]')?.focus({preventScroll:true});return;
  case 'splash-open-wallpapers':
   if (!devices.includes(value)) return;
   ui.splashPicker = {device:value,choice:ui.splashDraft[value]};
   ui.section = 'splash-wallpaper';render();return;
  case 'splash-preset':
   picker.pending = null;
   picker.choice = wallpaperChoice(value);render();return;
  case 'splash-choose-file':
   document.getElementById('splash-file')?.click();return;
  case 'splash-file': {
   const file = event.target.files[0];
   if (!file) return;
   picker.pending = file;
   render();
   try {
    const image = await readWallpaper(file);
    if (ui.splashPicker !== picker || picker.pending !== file) return;
    picker.choice = image;
   } catch (error) {
    if (ui.splashPicker !== picker || picker.pending !== file) return;
    throw error;
   } finally {
    if (ui.splashPicker === picker && picker.pending === file) {picker.pending = null;render();}
   }
   return;
  }
  case 'splash-use-wallpaper':
   if (!picker || picker.pending) return;
   ui.splashDraft[picker.device] = picker.choice;
   ui.splashPicker = null;ui.section = 'splash';render();return;
  case 'form:splash': {
   const form = new FormData(event.target);
   const draft = {...ui.splashDraft,motto:String(form.get('motto')??'').slice(0,mottoLimit),enabled:form.has('enabled')};
   api.store.update(data=>{data.settings.splash=draft;});
   markSplashEntered(ui.splashOwner);
   ui.splashDraft = splashSettings(state().settings);
   notify('开屏设置已保存');return;
  }
 }
}
