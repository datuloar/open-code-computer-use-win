export function webControls(input, share = null) {
  const { action, ref, value } = input;
  const fail = (error) => ({ error });
  if (!['http:', 'https:'].includes(location.protocol)) return fail('not a web document');
  if (share && (window !== window.top || location.origin !== share.origin || location.href !== share.url || !document.hidden ||
      document.hasFocus() || document.prerendering || Date.now() >= share.until ||
      globalThis.openCodeWindow?.key !== share.key)) return { revoked: true };
  if (share && navigator.userActivation?.isActive) return fail('wait for the previous user gesture to expire');
  const state = globalThis.openCodeWindow ??= { byId: new Map(), nodes: new WeakMap() };
  const clean = text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const hidden = el => !el.isConnected || el.closest('[hidden],[inert],[aria-hidden=true]') ||
    getComputedStyle(el).visibility !== 'visible' || getComputedStyle(el).opacity === '0';
  const disabled = el => el.matches(':disabled,[aria-disabled=true]') || !!el.closest('[inert]');
  const protectedField = el => el.matches('input[type=password],input[autocomplete~="current-password"],input[autocomplete~="new-password"]')
    || el.type === 'password' || getComputedStyle(el).webkitTextSecurity !== 'none' ||
    (share && (el.matches('input[type=file],input[type=hidden]') ||
      /(?:^|\s)(one-time-code|cc-\S+|current-password|new-password)(?:$|\s)/i.test(el.autocomplete || '')));
  const textBox = el => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement &&
    ['text', 'search', 'tel', 'url', 'email'].includes(el.type));
  const route = el => el.matches('a[href],[role=link]') ||
    (el.matches('button,input[type=button],a,[role=button],[tabindex]') &&
      /(?:\blocation\b|\bopen\s*\()/.test(el.getAttribute('onclick') || ''));
  function candidate(el) {
    let href = el.getAttribute('href')?.trim() || '';
    let script = el.getAttribute('onclick')?.trim() || null;
    if (script && /^return\s+false\s*;?$/.test(script)) script = null;
    if (/^javascript:/i.test(href)) {
      if (!/^javascript:\s*(?:void\s*\(\s*0\s*\)|;?)\s*;?$/i.test(href)) {
        if (script) return;
        script = href;
      }
      href = '';
    }
    if (href === '#' && script) href = '';
    if (!href && el.matches('[role=link]')) href = el.getAttribute('data-href') || '';
    return { href, script, base: document.baseURI };
  }
  const role = el => {
    if (textBox(el) || el.type === 'password') return 'Edit';
    if (el.matches('input[type=checkbox],[role=checkbox],[role=switch]')) return 'CheckBox';
    if (el.matches('input[type=radio],[role=radio]')) return 'RadioButton';
    if (share && route(el)) return 'Hyperlink';
    if (el.matches('button,input[type=button],input[type=submit],[role=button]')) return 'Button';
    if (el.matches('a[href],[role=link]')) return 'Hyperlink';
    if (el.matches('select')) return 'ComboBox';
    if (el.matches('summary')) return 'Summary';
    if (el === document.scrollingElement) return 'Document';
    if (el.matches('h1,h2,h3,[role=heading]')) return 'Heading';
    return 'Control';
  };
  const label = el => clean(el.getAttribute('aria-label') ||
    (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent).join(' ').trim()
    || el.labels?.[0]?.innerText || el.getAttribute('placeholder') || el.title ||
    (el === document.scrollingElement ? document.title : el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ?
      (['button', 'submit'].includes(el.type) ? el.getAttribute('value') : '') : el.innerText) || el.id || el.getAttribute('name'));
  function describe(el) {
    const rect = el.getBoundingClientRect();
    return { role: role(el), name: label(el), enabled: !disabled(el), left: Math.round(rect.left), top: Math.round(rect.top),
      width: Math.round(rect.width), height: Math.round(rect.height) };
  }
  const signature = (el, info) => JSON.stringify([info, location.href, el.type, el.id, el.getAttribute('href'),
    el.getAttribute('name'), el.getAttribute('formaction'), el.form?.action, el.type === 'password',
    share && route(el) ? [document.baseURI, el.getAttribute('onclick'), el.getAttribute('data-href'),
      el.getAttribute('target'), el.hasAttribute('download'), document.querySelector('base[target]')?.target] : null]);
  const fieldValue = el => {
    if (protectedField(el)) return null;
    if (el instanceof HTMLSelectElement && !el.multiple) return el.selectedOptions[0]?.label ?? '';
    return textBox(el) ? el.value : null;
  };
  if (action === 'tree') {
    const lines = [];
    const query = share ? '' : clean(input.query).toLowerCase();
    const offset = share ? 0 : input.offset ?? 0;
    const limit = !share && input.pageSize === 32 ? 32 : 120;
    let skipped = 0;
    let more = false;
    const elements = document.querySelectorAll('html,input:not([type=hidden]),textarea,select,button,summary,a[href],a[onclick],h1,h2,h3,[role],[tabindex]');
    for (let i = 0; i < Math.min(elements.length, 3000); i++) {
      const el = elements[i];
      if (hidden(el)) continue;
      const info = describe(el);
      if (info.width < 1 || info.height < 1) continue;
      if (query && !info.name.toLowerCase().includes(query)) continue;
      if (skipped < offset) { skipped++; continue; }
      if (lines.length === limit) { more = true; break; }
      const sig = signature(el, info);
      let token = state.nodes.get(el);
      let entry = state.byId.get(token);
      const old = fieldValue(el);
      if (!entry || entry.sig !== sig || entry.old !== old) {
        const bytes = crypto.getRandomValues(new Uint8Array(8));
        token = (lines.length + 1) + '-1-' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        state.nodes.set(el, token);
        if (state.byId.size >= 480) state.byId.delete(state.byId.keys().next().value);
        entry = { el, sig, old: old?.length > 2000 ? undefined : old };
        state.byId.set(token, entry);
      }
      lines.push('[' + token + '] ' + info.role + ' ' + JSON.stringify(info.name) + ' @' +
        Math.round(info.left + info.width / 2) + ',' + Math.round(info.top + info.height / 2) + (info.enabled ? '' : ' disabled'));
      if (share && lines.length === limit) break;
    }
    const next = more ? ', next offset=' + (offset + lines.length) :
      !share && elements.length > 3000 ? ', scan limited to 3000 candidates' : '';
    return { text: 'TREE ' + clean(document.title) + ' (' + lines.length + ' controls, top frame' + next + ')\n' + lines.join('\n') };
  }
  const isPoint = action === 'click' || action === 'drag';
  const entry = state.byId.get(ref);
  function point(x, y) {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null;
    const element = document.elementFromPoint(x, y);
    return element?.closest('button,a,input,select,textarea,[role=button],label,summary') || element;
  }
  const el = isPoint ? point(input.x, input.y) : entry?.el;
  if (!el || hidden(el) || el.ownerDocument !== document || el.matches('iframe,frame,embed,object'))
    return fail('missing, foreign or stale browser control; read the tree again');
  const info = describe(el);
  if (!isPoint && entry.sig !== signature(el, info)) return fail('stale browser ref; read the tree again');
  if (action === 'inspect') {
    const field = fieldValue(el);
    const secret = protectedField(el);
    if (field !== null && field.length <= 2000) entry.old = field;
    return { text: JSON.stringify({ found: true, control: info, focused: el === document.activeElement,
      value: field?.slice(0, 2000) ?? null, valueStatus: secret ? 'protected' : field === null ? 'unsupported' : 'available',
      valueSource: field === null ? null : 'DOM', truncated: (field?.length ?? 0) > 2000, readOnly: field === null ? null : !!el.readOnly,
      toggle: info.role === 'CheckBox' ? (el.checked || el.getAttribute('aria-checked') === 'true' ? 'On' : 'Off') : null,
      selected: info.role === 'RadioButton' ? !!el.checked : null }) };
  }
  if (share && action === 'follow' && el.matches('a[download]')) return fail('downloads are unavailable in shared tabs');
  if (!info.enabled || protectedField(el) || el.matches('input[type=file],input[type=hidden],input[type=reset],a[download]') ||
      el.control?.matches('input[type=password],input[type=file]')) return fail('protected or disabled browser control');
  if (share) {
    if (action === 'follow') {
      if (!(el instanceof HTMLElement) || !route(el) || info.role !== 'Hyperlink' || info.width < 1 || info.height < 1)
        return fail('follow needs a visible hyperlink ref from this page');
      const target = el.getAttribute('target') ?? document.querySelector('base[target]')?.target ?? '';
      if (!['', '_self', '_blank'].includes(target.toLowerCase()) ||
          el.matches('[ping],[attributionsrc],[aria-haspopup]:not([aria-haspopup=false]),[formtarget],[formaction],[popovertarget]') ||
          (el.form && ['submit', 'image'].includes(el.type)))
        return fail('named windows, popups and form submission are unavailable in shared tabs');
      const link = candidate(el);
      if (!link) return fail('ambiguous link destination');
      if (!share.destination) return { candidate: link };
      const dest = new URL(share.destination);
      if (dest.origin !== share.origin || dest.username || dest.password || !['https:', 'http:'].includes(dest.protocol))
        return fail('the requested link changed or left the shared site');
      location.assign(dest.href);
      return { started: true };
    }
    if (!['set', 'append', 'select', 'toggle', 'invoke', 'scroll', 'expand', 'collapse'].includes(action))
      return fail('shared tabs require a supported control ref');
    const link = el.closest('a[href],area[href],[role=link]') || info.role === 'Hyperlink' || route(el);
    if (link || el.hasAttribute('formtarget') || el.hasAttribute('popovertarget') ||
        (el.form && ['submit', 'image'].includes(el.type)) || el.closest('[download]'))
      return fail('use follow for same-site link navigation. Downloads and form submission are unavailable in shared tabs');
    if (/(?:copy|paste|cut\b|clipboard|upload|download|print\b|share\b|копир|вставить|вырезать|буфер|скачать|загрузить|печать|поделиться)/iu
        .test([info.name, el.title, el.id, el.getAttribute('aria-label')].join(' ')))
      return fail('clipboard and system commands are unavailable in shared tabs');
  }
  const delivered = text => share ? { text } : { text, box: [info.left, info.top, info.width, info.height] };
  if (action === 'set' || action === 'append') {
    const previous = fieldValue(el);
    if (!textBox(el) || previous === null || el.readOnly || previous !== entry.old || previous.length > 2000)
      return fail('field changed, read-only or unsupported; inspect it again');
    const next = action === 'append' ? previous + value : value;
    if (next.length > 2000 || (el.maxLength >= 0 && next.length > el.maxLength)) return fail('requested field value is too long');
    el.value = next;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (!el.isConnected || fieldValue(el) !== next) return fail('field may have changed; inspect it before retrying');
    entry.old = next;
    return delivered('VERIFIED ' + action + ' ' + next.length + ' chars');
  }
  if (action === 'select' && value !== undefined) {
    if (!(el instanceof HTMLSelectElement) || el.multiple || fieldValue(el) !== entry.old)
      return fail('expected an unchanged single-select list');
    const options = Array.from(el.options).filter(option => option.label === value);
    if (options.length !== 1 || disabled(options[0])) return fail('expected one enabled option with that exact label');
    el.selectedIndex = options[0].index;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (!el.isConnected || el.selectedOptions[0] !== options[0] || fieldValue(el) !== value)
      return fail('list selection may have changed; inspect it before retrying');
    entry.old = value;
    return delivered('VERIFIED select');
  }
  if (action === 'scroll') {
    el.scrollBy(0, Math.max(el.clientHeight > innerHeight ? innerHeight : el.clientHeight, 1) * (value === 'down' ? 1 : -1));
  } else if (action === 'key') {
    for (const kind of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(kind, { key: value, bubbles: true }));
  } else if (action === 'drag') {
    if (point(input.to_x, input.to_y) !== el) return fail('drag requires both points on one element');
    const mouse = (kind, x, y, buttons) => el.dispatchEvent(new MouseEvent(kind, { bubbles: true, clientX: x, clientY: y, buttons }));
    mouse('mousedown', input.x, input.y, 1);
    try {
      for (let i = 1; i <= 12; i++) mouse('mousemove', input.x + (input.to_x - input.x) * i / 12,
        input.y + (input.to_y - input.y) * i / 12, 1);
    } finally { mouse('mouseup', input.to_x, input.to_y, 0); }
  } else if (action === 'click') {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: input.x, clientY: input.y }));
  } else if ((action === 'invoke' && ['Button', 'Hyperlink', 'Summary'].includes(info.role)) ||
      (action === 'toggle' && info.role === 'CheckBox') || (action === 'select' && info.role === 'RadioButton')) {
    el.click();
  } else if (['expand', 'collapse'].includes(action) && el.parentElement?.matches('details') && el.matches('summary')) {
    el.parentElement.open = action === 'expand';
  } else return fail('unsupported browser action for this element');
  return delivered('DELIVERED ' + action + '; verify the page');
}
