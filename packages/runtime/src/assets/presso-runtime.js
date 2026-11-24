(() => {
  const configEl = document.getElementById('presso-runtime-config');
  const config = configEl ? JSON.parse(configEl.textContent || '{}') : {};
  const slides = Array.from(document.querySelectorAll('.presso-slide'));
  const buildItemSelector = ':scope > .presso-slide-body [data-build-item]';
  const buildStepProperty = '--presso-build-step';
  const authoredBuildStepStyles = new WeakMap();
  const authoredBuildStates = new WeakMap();
  const morphAnimations = new Set();
  applySlideAssetVars();
  const slideMetadata = Array.isArray(config.slides) ? config.slides : [];
  const slideCount = Math.max(slides.length, slideMetadata.length);
  const progress = document.querySelector('.presso-progress > span');
  const mode = document.body.dataset.mode || 'deck';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  function updateMotion() {
    document.body.dataset.motion = (mode === 'deck' || mode === 'embed') && !reducedMotion.matches ? 'on' : 'off';
    if (document.body.dataset.motion !== 'on') cancelMorphs();
  }
  updateMotion();
  reducedMotion.addEventListener('change', updateMotion);
  const serverSync = Boolean(config.server);
  const notesAllowed = config.notesPublic !== false;
  const routes = config.routes || {};
  const editing = config.editing || {};
  const canNavigateSlides = ['deck', 'embed', 'presenter', 'control'].includes(mode);
  const canDirectFullscreen = mode === 'deck' || mode === 'embed';
  const canScaleDeckSlide = mode === 'deck' || mode === 'embed';
  const canRemoteControlFullscreen = mode === 'presenter' || mode === 'control';
  const canSwipeNavigate = !serverSync && (mode === 'deck' || mode === 'embed');
  const canEditSlides = Boolean(serverSync && editing.enabled && editing.slideEndpoint && (mode === 'deck' || mode === 'presenter'));
  const canCreateSlides = Boolean(canEditSlides && editing.createEndpoint);
  let controllerUrls = Array.isArray(config.controlUrls) ? config.controlUrls : [];
  const channel = !serverSync && 'BroadcastChannel' in window ? new BroadcastChannel('presso') : null;
  const notesSizeKey = 'presso:presenter-notes-size';
  const timerStartKey = 'presso:presenter-started-at';
  const teleprompterEnabledKey = 'presso:teleprompter-enabled';
  const teleprompterPausedKey = 'presso:teleprompter-paused';
  const teleprompterWpmKey = 'presso:teleprompter-wpm';
  const editPendingOpenKey = 'presso:edit-open-index';
  const editPendingOpenMs = 30000;
  const teleprompterDefaultWpm = 160;
  const teleprompterMinWpm = 80;
  const teleprompterMaxWpm = 220;
  const teleprompterStepWpm = 10;
  const teleprompterMaxLagMs = 8000;
  const presenterNotesDefaultPx = 20;
  const presenterNotesMinPx = 14;
  const presenterNotesMaxPx = 38;
  const presenterNotesStepPx = 2.4;
  const swipeMinDistance = 48;
  const swipeMaxDistance = 96;
  const swipeDistanceRatio = 1.5;
  const builtInLayouts = ['title', 'section', 'statement', 'bullets', 'image', 'image-title', 'two-column', 'logos', 'code', 'demo', 'blank'];
  const initialHashState = parseHashState(location.hash);
  let index = clampIndex(initialHashState?.index ?? 0);
  let buildStep = clampBuildStep(initialHashState?.buildStep ?? 0, index);
  let nav = 'start';
  let presentationFullscreen = false;
  let fullscreenDialogMode = 'enter';
  let wakeLock = null;
  let wakeLockRequested = false;
  let selectedControllerUrl = null;
  let controllerUrlSelectedByUser = false;
  let presenterNotesSize = readPresenterNotesSize();
  let presenterStart = Number(sessionStorage.getItem(timerStartKey)) || Date.now();
  let teleprompterEnabled = sessionStorage.getItem(teleprompterEnabledKey) === 'true';
  let teleprompterPaused = sessionStorage.getItem(teleprompterPausedKey) === 'true';
  let teleprompterWpm = clampNumber(Number(sessionStorage.getItem(teleprompterWpmKey)) || teleprompterDefaultWpm, teleprompterMinWpm, teleprompterMaxWpm);
  let teleprompterFrame = 0;
  let teleprompterStartTime = 0;
  let teleprompterStartScroll = 0;
  let teleprompterEndScroll = 0;
  let teleprompterDurationMs = 0;
  let editCurrentIndex = null;
  let editInitialValues = null;
  let editReturnFocus = null;
  let editSaving = false;
  let editCreating = false;
  let swipeGesture = null;
  let rehearsal;
  let stateWrites = Promise.resolve();
  let pendingStateWrites = 0;
  let pendingStateAck;
  let receivedState;
  let deferredState;
  let hasAppliedServerState = false;
  let serverEvents;
  if (mode === 'presenter') {
    sessionStorage.setItem(timerStartKey, String(presenterStart));
    setPresenterNotesSize(presenterNotesSize);
    persistTeleprompterState();
  }

  if (!notesAllowed) {
    document.body.dataset.notesVisible = 'false';
  } else {
    const noteParam = new URLSearchParams(location.search).get('notes');
    if (noteParam === '1' || noteParam === 'true') {
      document.body.dataset.notesVisible = 'true';
    }
  }

  function setIndex(next, source = 'local', nextBuildStep = 0, requestedNav) {
    if (!canNavigateSlides) return;
    const previousIndex = index;
    index = clampIndex(next);
    const delta = index - previousIndex;
    if (source === 'init') {
      nav = 'start';
    } else if (delta !== 0) {
      nav = requestedNav === 'jump' || Math.abs(delta) > 1 ? 'jump' : (delta > 0 ? 'forward' : 'back');
    }
    buildStep = clampBuildStep(nextBuildStep, index);
    const morphFrom = delta !== 0 && nav !== 'start' && document.body.dataset.motion === 'on' &&
      typeof Element.prototype.animate === 'function' && typeof DOMMatrix === 'function'
      ? new Map(Array.from(morphTargets(slides[previousIndex]), ({ name, rect }) => [name, rect]))
      : undefined;
    renderActiveSlide();
    if (delta !== 0) cancelMorphs();
    document.body.dataset.currentSlide = String(index);
    document.body.dataset.currentBuildStep = String(buildStep);
    if (progress && slideCount) progress.style.width = String(progressPercent(index)) + '%';
    if (canDirectFullscreen && slides.length) history.replaceState(null, '', stateHash(index, buildStep));
    if (morphFrom?.size) playMorph(morphFrom, slides[index]);
    updateStateViews(source === 'init' || previousIndex !== index);
    localStorage.setItem('presso:index', String(index));
    localStorage.setItem('presso:buildStep', String(buildStep));
    if (delta !== 0) rehearsal?.visit(slideMetadata[index]);
    if (source === 'local') {
      const position = delta !== 0 && nav === 'jump' ? { buildStep, index, nav } : { buildStep, index };
      channel?.postMessage(position);
      postState(index, position);
    }
  }

  function go(delta) {
    if (delta > 0) {
      const maxStep = slideBuildSteps(index);
      if (buildStep < maxStep) {
        setIndex(index, 'local', buildStep + 1);
      } else if (index < slideCount - 1) {
        setIndex(index + 1);
      }
      return;
    }
    if (delta < 0) {
      if (buildStep > 0) {
        setIndex(index, 'local', buildStep - 1);
      } else if (index > 0) {
        const previousIndex = clampIndex(index - 1);
        setIndex(previousIndex, 'local', slideBuildSteps(previousIndex));
      }
    }
  }

  function isEditableTarget(target) {
    return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  }

  function toggleNotes() {
    if (!notesAllowed) return;
    document.body.dataset.notesVisible = document.body.dataset.notesVisible === 'true' ? 'false' : 'true';
  }

  function toggleShortcuts(force) {
    const visible = force ?? document.body.dataset.shortcutsVisible !== 'true';
    document.body.dataset.shortcutsVisible = visible ? 'true' : 'false';
  }

  function enterFullscreen() {
    const request = document.documentElement.requestFullscreen?.();
    request?.then?.(hideFullscreenPrompt)?.catch?.(() => showFullscreenPrompt('enter'));
  }

  function exitFullscreen() {
    const exit = document.exitFullscreen?.();
    exit?.then?.(hideFullscreenPrompt)?.catch?.(() => {});
  }

  function openRoute(name) {
    if (!routes[name]) return;
    window.open(routes[name], `presso-${name}`, 'noopener');
  }

  function showControllerPopover() {
    const popover = document.querySelector('[data-controller-popover]');
    if (!(popover instanceof HTMLElement)) return;
    popover.hidden = false;
    updateControllerPopoverUrls(availableControllerUrls());
    refreshControllerUrls().then((urls) => updateControllerPopoverUrls(availableControllerUrls(urls)));
  }

  function updateControllerPopoverUrls(urls) {
    const url = controllerUrlSelectedByUser && selectedControllerUrl && urls.includes(selectedControllerUrl) ? selectedControllerUrl : urls[0];
    selectedControllerUrl = url;
    renderControllerUrlOptions(urls, url);
    selectControllerUrl(url);
  }

  function hideControllerPopover() {
    const popover = document.querySelector('[data-controller-popover]');
    if (popover instanceof HTMLElement) popover.hidden = true;
  }

  async function refreshControllerUrls() {
    if (!serverSync) return controllerUrls;
    try {
      const response = await fetch('/control-urls', { cache: 'no-store' });
      if (!response.ok) return controllerUrls;
      const data = await response.json();
      if (Array.isArray(data.controlUrls)) {
        controllerUrls = data.controlUrls.filter((url) => typeof url === 'string' && url);
      }
    } catch {
      // Keep the embedded URLs if the dev-server helper is unavailable.
    }
    return controllerUrls;
  }

  function availableControllerUrls(urls = controllerUrls) {
    const routeUrl = new URL(routes.control || '/control', location.href).href;
    return [...new Set([...urls, routeUrl])];
  }

  function selectControllerUrl(url, userInitiated = false) {
    selectedControllerUrl = url;
    if (userInitiated) controllerUrlSelectedByUser = true;
    const popover = document.querySelector('[data-controller-popover]');
    if (!(popover instanceof HTMLElement)) return;
    const link = popover.querySelector('[data-controller-url]');
    const openLink = popover.querySelector('[data-controller-url-open]');
    const qr = popover.querySelector('[data-controller-qr]');
    if (link instanceof HTMLAnchorElement) {
      link.href = url;
      link.textContent = url;
    }
    if (openLink instanceof HTMLAnchorElement) {
      openLink.href = url;
    }
    if (qr instanceof HTMLElement) {
      renderQrCode(qr, url);
    }
    popover.querySelectorAll('input[data-action="controller-url-select"]').forEach((input) => {
      if (input instanceof HTMLInputElement) input.checked = input.value === url;
    });
  }

  function renderControllerUrlOptions(urls, selectedUrl) {
    const list = document.querySelector('[data-controller-url-list]');
    if (!(list instanceof HTMLFieldSetElement)) return;
    const legend = list.querySelector('legend') ?? document.createElement('legend');
    legend.textContent = 'Controller URL';
    list.replaceChildren(legend);
    urls.forEach((url) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      const text = document.createElement('span');
      const open = document.createElement('a');
      input.type = 'radio';
      input.name = 'presso-controller-url';
      input.value = url;
      input.checked = url === selectedUrl;
      input.dataset.action = 'controller-url-select';
      text.textContent = url;
      open.href = url;
      open.target = '_blank';
      open.rel = 'noreferrer';
      open.dataset.action = 'controller-url-open';
      open.dataset.controllerOpenUrl = url;
      open.ariaLabel = `Open ${url}`;
      open.textContent = '↗';
      label.append(input, text, open);
      list.append(label);
    });
  }

  async function openSlideEditor() {
    if (!canEditSlides || editSaving || editCreating) return;
    const overlay = editOverlay();
    if (!overlay) return;
    editReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditError('');
    setEditHelp(false);
    setEditTab('body', false);
    overlay.hidden = false;
    document.body.dataset.editing = 'true';
    setEditSaving(true);
    try {
      const response = await fetch(editSlideUrl(index), { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Slide source could not be loaded.');
      editCurrentIndex = Number(data.index);
      setEditValue('[data-edit-metadata]', data.metadataYaml || '');
      setEditValue('[data-edit-body]', data.bodyMarkdown || '');
      setEditValue('[data-edit-notes]', data.notesMarkdown || '');
      syncEditLayoutViews();
      captureEditInitialValues();
      const source = overlay.querySelector('[data-edit-source]');
      if (source) source.textContent = `${data.sourcePath || 'Slide source'} - slide ${editCurrentIndex + 1}`;
      focusEditTabField('body');
    } catch (error) {
      setEditError(error instanceof Error ? error.message : String(error));
    } finally {
      setEditSaving(false);
    }
  }

  function closeSlideEditor(force = false) {
    if ((editSaving || editCreating) && !force) return;
    if (!force && editHasChanges() && !window.confirm('Discard unsaved slide edits?')) return;
    const overlay = editOverlay();
    if (overlay) overlay.hidden = true;
    delete document.body.dataset.editing;
    editCurrentIndex = null;
    editInitialValues = null;
    sessionStorage.removeItem(editPendingOpenKey);
    setEditHelp(false);
    setEditError('');
    editReturnFocus?.focus();
    editReturnFocus = null;
  }

  async function saveSlideEditor() {
    if (!canEditSlides || editSaving || editCreating || editCurrentIndex === null || rehearsal?.capturing) return;
    setEditSaving(true);
    setEditError('');
    try {
      const response = await fetch(editSlideUrl(editCurrentIndex), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          metadataYaml: editValue('[data-edit-metadata]'),
          bodyMarkdown: editValue('[data-edit-body]'),
          notesMarkdown: editValue('[data-edit-notes]')
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Slide source could not be saved.');
      closeSlideEditor(true);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : String(error));
    } finally {
      setEditSaving(false);
    }
  }

  async function createSlideFromEditor() {
    if (!canCreateSlides || editSaving || editCreating || rehearsal?.capturing) return;
    if (editHasChanges() && !window.confirm('Create a new slide and discard unsaved edits?')) return;
    setEditCreating(true);
    setEditError('');
    try {
      const response = await fetch(editSlidesUrl(), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ afterIndex: index })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Slide could not be created.');
      const createdIndex = Number(data.index);
      if (Number.isFinite(createdIndex)) {
        sessionStorage.setItem(editPendingOpenKey, JSON.stringify({
          expiresAt: Date.now() + editPendingOpenMs,
          index: createdIndex
        }));
        history.replaceState(null, '', '#/' + createdIndex);
      }
      location.reload();
    } catch (error) {
      setEditError(error instanceof Error ? error.message : String(error));
      setEditCreating(false);
    }
  }

  function editSlideUrl(slideIndex) {
    const url = new URL(editing.slideEndpoint, location.href);
    url.searchParams.set('index', String(slideIndex));
    return url;
  }

  function editSlidesUrl() {
    return new URL(editing.createEndpoint, location.href);
  }

  function editOverlay() {
    const overlay = document.querySelector('[data-edit-overlay]');
    return overlay instanceof HTMLElement ? overlay : null;
  }

  function editValue(selector) {
    const field = document.querySelector(selector);
    return field instanceof HTMLTextAreaElement ? field.value : '';
  }

  function setEditValue(selector, value) {
    const field = document.querySelector(selector);
    if (field instanceof HTMLTextAreaElement) field.value = String(value);
  }

  function editValues() {
    return {
      metadataYaml: editValue('[data-edit-metadata]'),
      bodyMarkdown: editValue('[data-edit-body]'),
      notesMarkdown: editValue('[data-edit-notes]')
    };
  }

  function captureEditInitialValues() {
    editInitialValues = editValues();
  }

  function editHasChanges() {
    if (!editInitialValues) return false;
    const current = editValues();
    return current.metadataYaml !== editInitialValues.metadataYaml
      || current.bodyMarkdown !== editInitialValues.bodyMarkdown
      || current.notesMarkdown !== editInitialValues.notesMarkdown;
  }

  function setEditTab(name, focus = true) {
    const overlay = editOverlay();
    if (!overlay) return;
    overlay.dataset.editActiveTab = name;
    if (name === 'layout') syncEditLayoutViews();
    overlay.querySelectorAll('[data-edit-tab]').forEach((button) => {
      const selected = button.dataset.editTab === name;
      button.setAttribute('aria-selected', selected ? 'true' : 'false');
      button.tabIndex = selected ? 0 : -1;
    });
    overlay.querySelectorAll('[data-edit-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.editPanel !== name;
    });
    if (name !== 'metadata') setEditHelp(false);
    if (focus) focusEditTabField(name);
  }

  function focusEditTabField(name) {
    if (name === 'layout') {
      const selected = document.querySelector('[data-edit-layout-option][aria-checked="true"]');
      const custom = document.querySelector('[data-edit-layout-custom-input]');
      if (!selected && custom instanceof HTMLInputElement && custom.value) {
        custom.focus();
        return;
      }
      const fallback = document.querySelector('[data-edit-layout-option]');
      const target = selected instanceof HTMLElement ? selected : fallback;
      target?.focus();
      return;
    }
    const field = document.querySelector(`[data-edit-${name}]`);
    if (field instanceof HTMLTextAreaElement) field.focus();
  }

  function moveEditTab(delta) {
    const tabs = [...document.querySelectorAll('[data-edit-tab]')];
    if (!tabs.length) return;
    const current = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
    const next = (current + delta + tabs.length) % tabs.length;
    const name = tabs[next]?.dataset.editTab;
    if (name) setEditTab(name);
  }

  function setEditHelp(open) {
    const help = document.querySelector('[data-edit-help]');
    const button = document.querySelector('[data-action="edit-help"]');
    if (help instanceof HTMLElement) help.hidden = !open;
    if (button instanceof HTMLElement) button.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function selectEditLayout(layout) {
    const next = normaliseLayoutName(layout);
    if (!next) {
      setEditError('Layout names must start with a letter and use letters, numbers, underscores, or hyphens.');
      return;
    }
    const current = editValue('[data-edit-metadata]');
    const updated = updateMetadataLayout(current, next);
    if (!updated.ok) {
      setEditError(updated.error);
      setEditTab('metadata');
      return;
    }
    setEditValue('[data-edit-metadata]', updated.value);
    setEditError('');
    syncEditLayoutViews();
  }

  function selectCustomEditLayout() {
    const input = document.querySelector('[data-edit-layout-custom-input]');
    if (input instanceof HTMLInputElement) selectEditLayout(input.value);
  }

  function syncEditLayoutViews() {
    const layout = currentEditLayout();
    const builtIn = builtInLayouts.includes(layout);
    document.querySelectorAll('[data-edit-layout-option]').forEach((button) => {
      const selected = button.dataset.editLayoutOption === layout;
      button.setAttribute('aria-checked', selected ? 'true' : 'false');
      button.tabIndex = selected || (!builtIn && button.dataset.editLayoutOption === builtInLayouts[0]) ? 0 : -1;
      button.dataset.selected = selected ? 'true' : 'false';
    });
    const customInput = document.querySelector('[data-edit-layout-custom-input]');
    if (customInput instanceof HTMLInputElement) customInput.value = builtIn ? '' : layout;
    const current = document.querySelector('[data-edit-layout-current]');
    if (current) current.textContent = builtIn ? `Current: ${layout}` : `Current custom layout: ${layout}`;
  }

  function moveEditLayoutOption(delta) {
    const options = [...document.querySelectorAll('[data-edit-layout-option]')];
    if (!options.length) return;
    const current = options.findIndex((option) => option === document.activeElement);
    const next = (current + delta + options.length) % options.length;
    focusEditLayoutOption(next);
  }

  function focusEditLayoutOption(index) {
    const options = [...document.querySelectorAll('[data-edit-layout-option]')];
    const option = index < 0 ? options[options.length - 1] : options[index];
    if (option instanceof HTMLElement) option.focus();
  }

  function currentEditLayout() {
    const metadata = editValue('[data-edit-metadata]');
    const match = metadata.match(/^layout\s*:\s*(.*?)\s*$/m);
    const value = match ? unquoteYamlScalar(match[1] || '') : '';
    return normaliseLayoutName(value) || 'statement';
  }

  function updateMetadataLayout(metadata, layout) {
    if (looksInvalidMetadata(metadata)) {
      return { ok: false, error: 'Metadata YAML needs fixing before the layout can be changed.' };
    }
    const line = `layout: ${quoteYamlScalar(layout)}`;
    const lines = metadata.split(/\r?\n/);
    const index = lines.findIndex((value) => /^layout\s*:/.test(value));
    if (index >= 0) {
      lines[index] = line;
      return { ok: true, value: lines.join('\n') };
    }
    const clean = metadata.replace(/(?:\r?\n)+$/, '');
    return { ok: true, value: clean ? `${clean}\n${line}` : line };
  }

  function looksInvalidMetadata(metadata) {
    const flowOpen = (metadata.match(/[\[{]/g) || []).length;
    const flowClose = (metadata.match(/[\]}]/g) || []).length;
    if (flowOpen !== flowClose) return true;
    return metadata.split(/\r?\n/).some((line) => {
      const clean = line.trim();
      return clean && !clean.startsWith('#') && !line.startsWith(' ') && !line.includes(':');
    });
  }

  function normaliseLayoutName(value) {
    const clean = String(value || '').trim();
    return /^[a-zA-Z][\w-]*$/.test(clean) ? clean : '';
  }

  function quoteYamlScalar(value) {
    return /^[a-zA-Z][\w-]*$/.test(value) ? value : JSON.stringify(value);
  }

  function unquoteYamlScalar(value) {
    const clean = String(value || '').trim();
    if ((clean.startsWith('"') && clean.endsWith('"')) || (clean.startsWith("'") && clean.endsWith("'"))) {
      return clean.slice(1, -1);
    }
    return clean;
  }

  function isEditHelpOpen() {
    const help = document.querySelector('[data-edit-help]');
    return help instanceof HTMLElement && !help.hidden;
  }

  function trapEditFocus(event) {
    if (event.key !== 'Tab') return false;
    const overlay = editOverlay();
    if (!overlay) return false;
    const focusable = [...overlay.querySelectorAll('a[href], button, textarea, input, select, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el instanceof HTMLElement && !el.disabled && !el.closest('[hidden]'));
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return false;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
      return true;
    }
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
      return true;
    }
    return false;
  }

  function setEditSaving(saving) {
    editSaving = saving;
    refreshEditActionStates();
  }

  function setEditCreating(creating) {
    editCreating = creating;
    refreshEditActionStates();
  }

  function refreshEditActionStates() {
    document.querySelectorAll('[data-edit-save]').forEach((button) => {
      button.disabled = editSaving || editCreating;
      setControlLabel(button, editSaving ? 'Saving...' : 'Save');
    });
    document.querySelectorAll('[data-edit-new-slide]').forEach((button) => {
      button.hidden = !canCreateSlides;
      button.disabled = !canCreateSlides || editSaving || editCreating;
      setControlLabel(button, editCreating ? 'Creating...' : 'New slide');
    });
  }

  function setEditError(message) {
    const error = document.querySelector('[data-edit-error]');
    if (!(error instanceof HTMLElement)) return;
    error.hidden = !message;
    error.textContent = message;
  }

  function isEditOpen() {
    const overlay = editOverlay();
    return Boolean(overlay && !overlay.hidden);
  }

  function applySlideAssetVars() {
    const deckUrl = new URL('../', import.meta.url);
    const previews = document.querySelectorAll('template[data-slide-preview-template]');
    const roots = [document, ...Array.from(previews, (preview) => preview.content)];
    for (const root of roots) {
      for (const slide of root.querySelectorAll('.presso-slide[data-presso-asset-vars]')) {
        const declarations = JSON.parse(slide.dataset.pressoAssetVars).map(([name, parts]) => {
          const value = parts.map((part) => typeof part === 'string'
            ? part
            : `url(${JSON.stringify(new URL(part.href, deckUrl).href)})`).join('');
          return `${name}: ${value};`;
        });
        const currentStyle = slide.getAttribute('style');
        if (currentStyle) declarations.unshift(currentStyle);
        slide.setAttribute('style', declarations.join(' '));
        slide.removeAttribute('data-presso-asset-vars');
      }
    }
  }

  function renderActiveSlide() {
    slides.forEach((slide, i) => {
      const active = i === index;
      slide.classList.toggle('is-active', active);
      if (active) {
        slide.dataset.nav = nav;
        applyBuildStep(slide, buildStep);
      } else {
        delete slide.dataset.nav;
        clearBuildStep(slide);
      }
    });
  }

  function applyBuildStep(slide, step) {
    if (!authoredBuildStepStyles.has(slide)) {
      authoredBuildStepStyles.set(slide, {
        value: slide.style.getPropertyValue(buildStepProperty),
        priority: slide.style.getPropertyPriority(buildStepProperty)
      });
    }
    slide.dataset.buildCurrentStep = String(step);
    slide.style.setProperty(buildStepProperty, String(step));
    slide.querySelectorAll(buildItemSelector).forEach((item) => {
      if (!authoredBuildStates.has(item)) authoredBuildStates.set(item, item.getAttribute('data-build-state'));
      if (item.dataset.buildDelay !== undefined) item.style.setProperty('--presso-build-delay', item.dataset.buildDelay);
      const start = buildStepValue(item.dataset.buildStep);
      const until = buildStepValue(item.dataset.buildUntil);
      let state = 'shown';
      if (until && step >= until) state = 'gone';
      else if (step < start) state = 'pending';
      else if (start && step === start) state = 'current';
      const visible = state === 'shown' || state === 'current';
      item.dataset.buildState = state;
      item.dataset.buildVisible = visible ? 'true' : 'false';
      if (visible) item.removeAttribute('aria-hidden');
      else item.setAttribute('aria-hidden', 'true');
    });
  }

  function clearBuildStep(slide) {
    delete slide.dataset.buildCurrentStep;
    const authored = authoredBuildStepStyles.get(slide);
    if (authored) {
      slide.style.setProperty(buildStepProperty, authored.value, authored.priority);
      authoredBuildStepStyles.delete(slide);
    }
    slide.querySelectorAll(buildItemSelector).forEach((item) => {
      const authoredState = authoredBuildStates.get(item);
      if (authoredState === null) delete item.dataset.buildState;
      else if (authoredState !== undefined) item.dataset.buildState = authoredState;
      authoredBuildStates.delete(item);
      delete item.dataset.buildVisible;
      item.removeAttribute('aria-hidden');
    });
  }

  function* morphTargets(slide) {
    const names = new Set();
    for (const element of slide?.querySelectorAll(':scope > .presso-slide-body [data-morph]') ?? []) {
      const name = element.getAttribute('data-morph');
      if (!name || names.has(name)) continue;
      names.add(name);
      if (element.closest('[data-build-visible="false"]') || getComputedStyle(element).visibility !== 'visible') continue;
      const rect = isSvgMorphContainer(element) && element.querySelector('[data-build-item]')
        ? visibleSvgBounds(element, document.createRange())
        : element.getBoundingClientRect();
      if (rect && (rect.width > 0 || rect.height > 0)) yield { element, name, rect };
    }
  }

  function isSvgMorphContainer(element) {
    return element instanceof SVGTextContentElement ||
      (element instanceof SVGGraphicsElement && ['g', 'a', 'switch'].includes(element.localName));
  }

  function visibleSvgBounds(container, range) {
    // The native box includes shapes and glyphs that still occupy space while a build hides them.
    const visibleText = container instanceof SVGTextContentElement && getComputedStyle(container).visibility === 'visible';
    let bounds;
    for (const child of container.childNodes) {
      let rect;
      if (child.nodeType === Node.TEXT_NODE && visibleText) {
        range.selectNodeContents(child);
        rect = range.getBoundingClientRect();
      } else if (child instanceof SVGGraphicsElement && child.localName !== 'defs' && !child.matches('[data-build-visible="false"]')) {
        const style = getComputedStyle(child);
        if (style.display === 'none' || Number(style.opacity) === 0) continue;
        if (isSvgMorphContainer(child) && child.querySelector('[data-build-item]')) rect = visibleSvgBounds(child, range);
        else if (style.visibility === 'visible') rect = child.getBoundingClientRect();
      }
      if (!rect || (!rect.width && !rect.height)) continue;
      if (!bounds) {
        bounds = rect;
        continue;
      }
      const left = Math.min(bounds.left, rect.left);
      const top = Math.min(bounds.top, rect.top);
      const width = Math.max(bounds.right, rect.right) - left;
      const height = Math.max(bounds.bottom, rect.bottom) - top;
      bounds = new DOMRect(left, top, width, height);
    }
    return bounds;
  }

  function cancelMorphs() {
    for (const animation of morphAnimations) animation.cancel();
    morphAnimations.clear();
  }

  function playMorph(from, slide) {
    if (!slide) return;
    const style = getComputedStyle(slide);
    const duration = morphDuration(style.getPropertyValue('--presso-morph-duration'));
    if (duration === 0) return;
    const easing = style.getPropertyValue('--presso-morph-easing').trim() || 'cubic-bezier(0.6, 0, 0.2, 1)';
    const targets = new Map();
    for (const { element, name, rect } of morphTargets(slide)) {
      const previous = from.get(name);
      if (!previous) continue;
      if ((rect.width === 0) !== (previous.width === 0) || (rect.height === 0) !== (previous.height === 0)) continue;
      // Invert the screen-space change so the incoming element starts at the outgoing rectangle.
      const screen = new DOMMatrix()
        .translate(previous.left, previous.top)
        .scale(rect.width ? previous.width / rect.width : 1, rect.height ? previous.height / rect.height : 1)
        .translate(-rect.left, -rect.top);
      let ancestor = element.parentElement;
      while (ancestor && !targets.has(ancestor)) ancestor = ancestor.parentElement;
      // A matched ancestor will already apply its own screen-space change to this target.
      const localScreen = ancestor ? targets.get(ancestor).screen.inverse().multiply(screen) : screen;
      try {
        const frames = morphFrames(element, localScreen, rect, slide);
        if (frames) targets.set(element, { frames, screen });
      } catch {
        // A target with an unsupported transform can appear in its own place.
      }
    }

    const viewports = new Set();
    for (const [element, { frames }] of targets) {
      try {
        trackMorph(element.animate(frames, { duration, easing }));
        for (let viewport = element.ownerSVGElement; viewport && !viewports.has(viewport); viewport = viewport.ownerSVGElement) {
          viewports.add(viewport);
          if (getComputedStyle(viewport).overflow === 'visible') continue;
          // Let shapes paint outside the destination viewport while they cross the slide.
          const visible = { overflowX: 'visible', overflowY: 'visible' };
          trackMorph(viewport.animate([visible, visible], { duration }));
        }
      } catch {
        // The unanimated destination remains usable if the browser cannot start the effect.
      }
    }
  }

  function trackMorph(animation) {
    morphAnimations.add(animation);
    const clear = () => morphAnimations.delete(animation);
    animation.addEventListener('finish', clear, { once: true });
    animation.addEventListener('cancel', clear, { once: true });
  }

  function morphFrames(element, screen, rect, slide) {
    if (element instanceof SVGGraphicsElement && !(element instanceof SVGSVGElement)) {
      const parent = element.parentElement;
      if (!(parent instanceof SVGGraphicsElement)) return;
      const parentMatrix = svgScreenMatrix(parent);
      const ownMatrix = svgScreenMatrix(element);
      if (!parentMatrix || !ownMatrix) return;
      const inverse = parentMatrix.inverse();
      const box = element.getBBox();
      const origin = new DOMMatrix().translate(box.x, box.y);
      const local = origin.inverse().multiply(inverse);
      const own = ownMatrix.multiply(origin);
      return morphKeyframes(local.multiply(screen).multiply(own), local.multiply(own), 'fill-box');
    }

    if (element instanceof SVGSVGElement && element.ownerSVGElement) return;
    const scale = slide.getBoundingClientRect().width / slide.offsetWidth || 1;
    const style = getComputedStyle(element);
    if ([style.translate, style.rotate, style.scale].some((value) => value && value !== 'none')) return;
    const transform = new DOMMatrix(style.transform === 'none' ? undefined : style.transform);
    const [x, y] = style.transformOrigin.split(' ').map(Number.parseFloat);
    const natural = new DOMMatrix().translate(x, y).multiply(transform).translate(-x, -y);
    if (!natural.is2D) return;
    const width = element.offsetWidth ?? Number.parseFloat(style.width);
    const height = element.offsetHeight ?? Number.parseFloat(style.height);
    // Locate the untransformed origin by undoing the offset of the transformed bounding box.
    const left = natural.e + Math.min(0, natural.a * width) + Math.min(0, natural.c * height);
    const top = natural.f + Math.min(0, natural.b * width) + Math.min(0, natural.d * height);
    const origin = new DOMMatrix().translate(rect.left - left * scale, rect.top - top * scale).scale(scale);
    const start = origin.inverse().multiply(screen).multiply(origin).multiply(natural);
    return morphKeyframes(start, natural, 'border-box');
  }

  function svgScreenMatrix(element) {
    const m = element.getScreenCTM();
    return m ? new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]) : undefined;
  }

  function morphKeyframes(start, end, transformBox) {
    if (![start, end].every((matrix) => [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f].every(Number.isFinite))) return;
    return [start, end].map(({ a, b, c, d, e, f }) => ({
      transformBox,
      // The SVG screen matrix already includes the individual CSS transforms.
      translate: 'none',
      rotate: 'none',
      scale: 'none',
      transformOrigin: '0 0',
      transform: `matrix(${a}, ${b}, ${c}, ${d}, ${e}, ${f})`
    }));
  }

  function morphDuration(value) {
    const match = /^(\d*\.?\d+)(ms|s)$/i.exec(value.trim());
    const milliseconds = match ? Number(match[1]) * (match[2].toLowerCase() === 's' ? 1000 : 1) : NaN;
    return Number.isFinite(milliseconds) ? milliseconds : 600;
  }

  function updateStateViews(resetSlide = true) {
    const activeSlide = slides[index];
    const nextSlide = slides[index + 1];
    const activeMetadata = slideMetadata[index];
    const nextMetadata = slideMetadata[index + 1];
    const activeNotes = activeSlide?.querySelector('.presso-slide-notes')?.innerHTML || '';
    const nextPreview = document.querySelector(`template[data-slide-preview-template="${index + 1}"]`);
    document.querySelectorAll('[data-current-title]').forEach((el) => {
      el.textContent = activeSlide?.dataset.title || activeMetadata?.title || '';
    });
    document.querySelectorAll('[data-next-title]').forEach((el) => {
      el.textContent = nextSlide?.dataset.title || nextMetadata?.title || 'End';
    });
    document.querySelectorAll('[data-next-preview]').forEach((el) => {
      el.innerHTML = nextPreview?.innerHTML || '';
    });
    document.querySelectorAll('[data-current-notes]').forEach((el) => {
      el.innerHTML = activeNotes;
    });
    updateNotesProgress();
    document.querySelectorAll('[data-current-position]').forEach((el) => {
      el.textContent = String(slideCount ? index + 1 : 0);
    });
    document.querySelectorAll('[data-slide-count]').forEach((el) => {
      el.textContent = String(slideCount);
    });
    document.querySelectorAll('[data-current-target-time], [data-timing]').forEach((el) => {
      el.textContent = activeSlide?.dataset.targetTime || 'No target';
    });
    updatePresenterPreviewScales();
    updateNavigationButtons();
    updatePresenterTimer();
    if (resetSlide) resetTeleprompterForSlide();
  }

  function updatePresenterPreviewScales() {
    if (mode !== 'presenter') return;
    document.querySelectorAll('aside .presso-stage, aside [data-next-preview]').forEach((frame) => {
      if (!(frame instanceof HTMLElement)) return;
      const slide = frame.querySelector('.presso-slide.is-active') || frame.querySelector('.presso-slide');
      if (!(slide instanceof HTMLElement)) return;
      const frameRect = frame.getBoundingClientRect();
      const slideRect = slide.getBoundingClientRect();
      const slideWidth = slide.offsetWidth || slideRect.width;
      const slideHeight = slide.offsetHeight || slideRect.height;
      if (!frameRect.width || !frameRect.height || !slideWidth || !slideHeight) return;
      const scale = Math.min(frameRect.width / slideWidth, frameRect.height / slideHeight);
      frame.style.setProperty('--presenter-preview-scale', String(scale));
      frame.style.setProperty('--presenter-preview-x', `${(frameRect.width - slideWidth * scale) / 2}px`);
      frame.style.setProperty('--presenter-preview-y', `${(frameRect.height - slideHeight * scale) / 2}px`);
    });
  }

  function updateDeckSlideScale() {
    if (!canScaleDeckSlide) return;
    const bodyStyle = getComputedStyle(document.body);
    const slideWidth = readPositivePixelValue(bodyStyle.getPropertyValue('--presso-slide-width'));
    const slideHeight = readPositivePixelValue(bodyStyle.getPropertyValue('--presso-slide-height'));
    if (!slideWidth || !slideHeight) return;
    const viewport = window.visualViewport;
    const viewportWidth = viewport?.width ?? window.innerWidth;
    const viewportHeight = viewport?.height ?? window.innerHeight;
    const horizontalPadding = readPixelValue(bodyStyle.paddingLeft) + readPixelValue(bodyStyle.paddingRight);
    const verticalPadding = readPixelValue(bodyStyle.paddingTop) + readPixelValue(bodyStyle.paddingBottom);
    const availableWidth = Math.max(1, viewportWidth - horizontalPadding);
    const availableHeight = Math.max(1, viewportHeight - verticalPadding);
    const scale = Math.min(availableWidth / slideWidth, availableHeight / slideHeight);
    const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
    document.body.style.setProperty('--presso-slide-scale', String(safeScale));
    document.body.style.setProperty('--presso-scaled-slide-width', `${slideWidth * safeScale}px`);
    document.body.style.setProperty('--presso-scaled-slide-height', `${slideHeight * safeScale}px`);
  }

  function readPixelValue(value) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function readPositivePixelValue(value) {
    const parsed = readPixelValue(value);
    return parsed > 0 ? parsed : 0;
  }

  function updatePresenterTimer() {
    const elapsedSeconds = Math.max(0, Math.floor((Date.now() - presenterStart) / 1000));
    document.querySelectorAll('[data-elapsed]').forEach((el) => {
      el.textContent = secondsToClock(elapsedSeconds);
    });
    const target = parseClock(slides[index]?.dataset.targetTime || '');
    const delta = target === undefined ? '' : formatDelta(elapsedSeconds - target);
    document.querySelectorAll('[data-time-delta]').forEach((el) => {
      el.textContent = delta || 'No target';
    });
  }

  function resetPresenterTimer() {
    presenterStart = Date.now();
    sessionStorage.setItem(timerStartKey, String(presenterStart));
    updatePresenterTimer();
  }

  function setPresenterNotesSize(next) {
    presenterNotesSize = clampNumber(next, presenterNotesMinPx, presenterNotesMaxPx);
    document.documentElement.style.setProperty('--presenter-notes-size', presenterNotesSize.toFixed(1) + 'px');
    sessionStorage.setItem(notesSizeKey, String(presenterNotesSize));
    restartTeleprompter(false);
  }

  function readPresenterNotesSize() {
    const stored = sessionStorage.getItem(notesSizeKey);
    if (!stored) return presenterNotesDefaultPx;
    const parsed = Number.parseFloat(stored);
    if (!Number.isFinite(parsed)) return presenterNotesDefaultPx;
    return parsed <= 3 ? parsed * 16 : parsed;
  }

  function toggleTeleprompter() {
    if (mode !== 'presenter') return;
    teleprompterEnabled = !teleprompterEnabled;
    teleprompterPaused = false;
    persistTeleprompterState();
    restartTeleprompter(true);
  }

  function toggleTeleprompterPause() {
    if (mode !== 'presenter' || !teleprompterEnabled) return;
    teleprompterPaused = !teleprompterPaused;
    persistTeleprompterState();
    if (teleprompterPaused) {
      stopTeleprompter();
    } else {
      restartTeleprompter(false);
    }
  }

  function setTeleprompterWpm(next) {
    if (mode !== 'presenter') return;
    teleprompterWpm = clampNumber(next, teleprompterMinWpm, teleprompterMaxWpm);
    persistTeleprompterState();
    restartTeleprompter(false);
  }

  function resetTeleprompterScroll() {
    if (mode !== 'presenter') return;
    restartTeleprompter(true);
  }

  function resetTeleprompterForSlide() {
    if (mode !== 'presenter') return;
    restartTeleprompter(true);
  }

  function restartTeleprompter(resetScroll) {
    if (mode !== 'presenter') return;
    stopTeleprompter();
    const notes = currentNotesElement();
    if (notes && resetScroll) notes.scrollTop = 0;
    updateNotesProgress();
    updateTeleprompterViews();
    if (!notes || !teleprompterEnabled || teleprompterPaused) return;
    startTeleprompter(notes, resetScroll);
  }

  function startTeleprompter(notes, resetScroll) {
    const scrollMax = Math.max(0, notes.scrollHeight - notes.clientHeight);
    if (!scrollMax) {
      updateTeleprompterViews();
      return;
    }

    const wordCount = countWords(notes.textContent || '');
    const firstBlockWords = countWords(firstNotesBlockText(notes));
    const fullDurationMs = Math.max(1000, (Math.max(1, wordCount) / teleprompterWpm) * 60000);
    teleprompterStartScroll = resetScroll ? 0 : notes.scrollTop;
    teleprompterEndScroll = scrollMax;
    teleprompterDurationMs = fullDurationMs * Math.max(0, (teleprompterEndScroll - teleprompterStartScroll) / Math.max(1, scrollMax));
    const delayMs = resetScroll ? Math.min(teleprompterMaxLagMs, (firstBlockWords / teleprompterWpm) * 60000) : 0;
    teleprompterStartTime = performance.now() + delayMs;
    notes.scrollTop = teleprompterStartScroll;
    updateNotesProgress();
    teleprompterFrame = requestAnimationFrame(runTeleprompter);
  }

  function runTeleprompter(now) {
    const notes = currentNotesElement();
    if (!notes || !teleprompterEnabled || teleprompterPaused) return;
    if (now < teleprompterStartTime) {
      teleprompterFrame = requestAnimationFrame(runTeleprompter);
      return;
    }

    const progress = teleprompterDurationMs > 0 ? clampNumber((now - teleprompterStartTime) / teleprompterDurationMs, 0, 1) : 1;
    notes.scrollTop = teleprompterStartScroll + ((teleprompterEndScroll - teleprompterStartScroll) * progress);
    updateNotesProgress();
    if (progress < 1) teleprompterFrame = requestAnimationFrame(runTeleprompter);
    else teleprompterFrame = 0;
  }

  function stopTeleprompter() {
    if (teleprompterFrame) cancelAnimationFrame(teleprompterFrame);
    teleprompterFrame = 0;
  }

  function updateTeleprompterViews() {
    if (mode !== 'presenter') return;
    document.body.dataset.teleprompter = teleprompterEnabled ? teleprompterPaused ? 'paused' : 'running' : 'off';
    document.querySelectorAll('[data-teleprompter-toggle]').forEach((button) => {
      setControlLabel(button, teleprompterEnabled ? 'Prompter on' : 'Prompter');
      button.setAttribute('aria-pressed', teleprompterEnabled ? 'true' : 'false');
    });
    document.querySelectorAll('[data-teleprompter-pause]').forEach((button) => {
      setControlLabel(button, teleprompterPaused ? 'Resume' : 'Pause');
      setControlIcon(button, teleprompterPaused ? '#presso-icon-play' : '#presso-icon-pause');
      button.disabled = !teleprompterEnabled;
    });
    document.querySelectorAll('[data-teleprompter-wpm]').forEach((el) => {
      setControlLabel(el, `${teleprompterWpm} wpm`);
    });
  }

  function persistTeleprompterState() {
    sessionStorage.setItem(teleprompterEnabledKey, String(teleprompterEnabled));
    sessionStorage.setItem(teleprompterPausedKey, String(teleprompterPaused));
    sessionStorage.setItem(teleprompterWpmKey, String(teleprompterWpm));
  }

  function currentNotesElement() {
    const notes = document.querySelector('[data-current-notes]');
    return notes instanceof HTMLElement ? notes : null;
  }

  function updateNotesProgress() {
    if (mode !== 'presenter') return;
    const notes = currentNotesElement();
    const progress = document.querySelector('[data-notes-progress]');
    const bar = progress?.querySelector('span');
    if (!(progress instanceof HTMLElement) || !(bar instanceof HTMLElement) || !notes) return;
    const scrollMax = Math.max(0, notes.scrollHeight - notes.clientHeight);
    const value = scrollMax > 0 ? notes.scrollTop / scrollMax : 1;
    const percent = clampNumber(value, 0, 1) * 100;
    bar.style.width = `${percent}%`;
    progress.setAttribute('aria-valuenow', percent.toFixed(2).replace(/\.?0+$/, ''));
  }

  function firstNotesBlockText(notes) {
    const block = notes.querySelector('p, li, blockquote, pre, h1, h2, h3, h4');
    return block?.textContent || notes.textContent || '';
  }

  function countWords(text) {
    return text.trim().split(/\s+/).filter(Boolean).length;
  }

  function requestPresentationFullscreen() {
    if (canDirectFullscreen) {
      if (document.fullscreenElement) {
        showFullscreenPrompt('exit');
      } else {
        enterFullscreen();
      }
      return;
    }
    if (!serverSync || !canRemoteControlFullscreen) return;
    if (presentationFullscreen) return;
    postCommand({ type: 'presentation-fullscreen-enter' });
  }

  async function toggleWakeLock() {
    if (isWakeLockActive()) {
      wakeLockRequested = false;
      await releaseWakeLock();
      updateWakeLockViews();
      return;
    }
    wakeLockRequested = true;
    await requestWakeLock();
  }

  async function requestWakeLock() {
    if (canUseNativeWakeLock()) {
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => {
          wakeLock = null;
          updateWakeLockViews();
        });
        updateWakeLockViews();
        return;
      } catch {
        wakeLock = null;
      }
    }
    wakeLockRequested = false;
    updateWakeLockViews('Unavailable');
  }

  async function releaseWakeLock() {
    if (wakeLock) {
      await wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }

  function isWakeLockActive() {
    return Boolean(wakeLock);
  }

  function canUseNativeWakeLock() {
    return window.isSecureContext && 'wakeLock' in navigator;
  }

  function canRequestWakeLock() {
    return canUseNativeWakeLock();
  }

  function handleWakeLockUnavailable() {
    if (!canRequestWakeLock()) {
      wakeLockRequested = false;
      updateWakeLockViews('Unavailable');
    }
  }

  function updateNavigationButtons() {
    document.querySelectorAll('button[data-action="prev"]').forEach((button) => {
      button.disabled = index <= 0 && buildStep <= 0;
    });
    document.querySelectorAll('button[data-action="next"]').forEach((button) => {
      button.disabled = !slideCount || (index >= slideCount - 1 && buildStep >= slideBuildSteps(index));
    });
  }

  function setSyncStatus(status) {
    document.querySelectorAll('[data-sync-status]').forEach((el) => {
      el.textContent = status;
    });
  }

  function updateFullscreenViews() {
    const active = canDirectFullscreen ? Boolean(document.fullscreenElement) : presentationFullscreen;
    document.body.dataset.presentationFullscreen = presentationFullscreen ? 'true' : 'false';
    document.querySelectorAll('button[data-action="fullscreen"]').forEach((button) => {
      const remoteControl = mode === 'control' || mode === 'presenter';
      setControlLabel(button, active
        ? remoteControl ? 'Full screen active' : 'Exit full screen'
        : 'Full screen');
      button.disabled = remoteControl && active;
    });
  }

  function setControlLabel(el, label) {
    const controlLabel = el.querySelector('[data-control-label]');
    if (controlLabel) controlLabel.textContent = label;
    else el.textContent = label;
  }

  function setControlIcon(el, href) {
    const icon = el.querySelector('use');
    if (icon) icon.setAttribute('href', href);
  }

  function updateWakeLockViews(label) {
    const active = isWakeLockActive();
    document.body.dataset.wakeLock = active ? 'true' : 'false';
    document.querySelectorAll('[data-wake-lock-toggle]').forEach((input) => {
      input.checked = active;
      input.disabled = label === 'Unavailable';
    });
    document.querySelectorAll('[data-wake-lock-label]').forEach((el) => {
      el.textContent = label || 'Keep awake';
    });
    document.querySelectorAll('[data-wake-lock-control]').forEach((el) => {
      el.dataset.active = active ? 'true' : 'false';
      el.dataset.unavailable = label === 'Unavailable' ? 'true' : 'false';
    });
  }

  function postState(next, extra = {}) {
    if (!serverSync || !canNavigateSlides) return Promise.resolve();
    setSyncStatus('Syncing');
    const updateId = crypto.getRandomValues(new Uint32Array(3)).join('-');
    const body = JSON.stringify({ buildStep, index: next, ...extra, updateId });
    pendingStateWrites += 1;
    // Send rapid local advances in the order they were displayed.
    stateWrites = stateWrites.then(async () => {
      const acknowledged = Promise.withResolvers();
      pendingStateAck = { updateId, resolve: acknowledged.resolve };
      const request = fetch('/state', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body,
        signal: AbortSignal.timeout(5000)
      }).then(async (response) => {
        if (!response.ok) throw new Error('State update failed');
        receiveServerState(await response.json());
      });
      // A matching server event confirms the write even if the HTTP reply is delayed.
      await Promise.race([request, acknowledged.promise]);
      setSyncStatus('Synced');
    }).catch(() => setSyncStatus('Offline')).finally(() => {
      pendingStateAck = undefined;
      pendingStateWrites -= 1;
      if (pendingStateWrites === 0 && deferredState) {
        applyServerState(deferredState);
        deferredState = undefined;
      }
    });
    return stateWrites;
  }

  function postCommand(command) {
    setSyncStatus('Syncing');
    return fetch('/command', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command)
    })
      .then((response) => {
        if (!response.ok) throw new Error('Command failed');
        setSyncStatus('Synced');
      })
      .catch(() => setSyncStatus('Offline'));
  }

  function connectServerEvents() {
    if (!serverSync) return;
    if (!('EventSource' in window)) {
      setSyncStatus('Unsupported');
      return;
    }
    serverEvents?.close();
    const events = new EventSource('/events');
    serverEvents = events;
    let awaitingSnapshot = true;
    events.addEventListener('open', () => {
      awaitingSnapshot = true;
      setSyncStatus('Synced');
    });
    events.addEventListener('state', (event) => {
      setSyncStatus('Synced');
      if (!canNavigateSlides) return;
      receiveServerState(JSON.parse(event.data), awaitingSnapshot);
      awaitingSnapshot = false;
    });
    events.addEventListener('command', (event) => {
      const command = JSON.parse(event.data);
      if (!canDirectFullscreen) return;
      if (command.type === 'presentation-fullscreen-enter') {
        showFullscreenPrompt('enter');
      }
    });
    events.addEventListener('reload', reloadDeck);
    events.addEventListener('slide-created', () => {
      // The creating page records the new slide in its URL before reloading.
      if (!editCreating) reloadDeck();
    });
    events.addEventListener('error', () => setSyncStatus('Reconnecting'));
  }

  function reloadDeck() {
    if (!rehearsal?.deferReload()) location.reload();
  }

  function receiveServerState(state, snapshot = false) {
    if (pendingStateAck?.updateId === state.updateId) pendingStateAck?.resolve();
    if (receivedState?.session === state.session && receivedState) {
      if (state.revision < receivedState.revision || (state.revision === receivedState.revision && !snapshot)) return;
    }
    receivedState = state;
    // Older echoes must not rewind a newer, already visible local advance.
    if (pendingStateWrites > 0) deferredState = state;
    else applyServerState(state);
  }

  function applyServerState(state) {
    if (typeof state.fullscreen === 'boolean') {
      presentationFullscreen = state.fullscreen;
      updateFullscreenViews();
    }
    const next = Number(state.index);
    if (!Number.isFinite(next)) return;
    if (rehearsal?.capturing && state.slideId && slideMetadata[next]?.id !== state.slideId) {
      rehearsal.interruptTimeline();
      return;
    }
    const source = !hasAppliedServerState && nav === 'start' ? 'init' : 'remote';
    hasAppliedServerState = true;
    setIndex(next, source, state.buildStep ?? 0, state.nav);
    rehearsal?.enableCapture();
  }

  function showFullscreenPrompt(mode) {
    fullscreenDialogMode = mode;
    const prompt = document.querySelector('[data-fullscreen-prompt]');
    if (prompt instanceof HTMLElement) {
      const title = prompt.querySelector('[data-fullscreen-title]');
      const message = prompt.querySelector('[data-fullscreen-message]');
      const confirm = prompt.querySelector('[data-fullscreen-confirm]');
      if (title) title.textContent = mode === 'exit' ? 'Exit full screen?' : 'Enter full screen?';
      if (message) {
        message.textContent = mode === 'exit'
          ? 'Confirm before leaving full screen on this presentation.'
          : 'Browsers require this confirmation on the presentation screen.';
      }
      if (confirm) confirm.textContent = mode === 'exit' ? 'Exit full screen' : 'Enter full screen';
      prompt.hidden = false;
    }
  }

  function hideFullscreenPrompt() {
    const prompt = document.querySelector('[data-fullscreen-prompt]');
    if (prompt instanceof HTMLElement) {
      prompt.hidden = true;
    }
  }

  function openPendingSlideEditor() {
    if (!canEditSlides) return;
    const raw = sessionStorage.getItem(editPendingOpenKey);
    if (raw === null) return;
    const pending = parsePendingSlideEditor(raw);
    if (!pending || pending.expiresAt < Date.now()) {
      sessionStorage.removeItem(editPendingOpenKey);
      return;
    }
    const pendingIndex = Number(pending.index);
    if (Number.isFinite(pendingIndex)) setIndex(pendingIndex, 'init');
    window.setTimeout(() => openSlideEditor(), 0);
  }

  function parsePendingSlideEditor(raw) {
    try {
      const value = JSON.parse(raw);
      if (value && Number.isFinite(Number(value.index)) && Number.isFinite(Number(value.expiresAt))) {
        return { expiresAt: Number(value.expiresAt), index: Number(value.index) };
      }
    } catch {
      const legacyIndex = Number(raw);
      if (Number.isFinite(legacyIndex)) return { expiresAt: Date.now() + editPendingOpenMs, index: legacyIndex };
    }
    return null;
  }

  function handleSwipePointerDown(event) {
    if (!canStartSwipe(event)) return;
    swipeGesture = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY
    };
  }

  function handleSwipePointerUp(event) {
    if (!swipeGesture || event.pointerId !== swipeGesture.pointerId) return;
    const dx = event.clientX - swipeGesture.startX;
    const dy = event.clientY - swipeGesture.startY;
    swipeGesture = null;
    const distance = Math.abs(dx);
    if (distance < swipeDistanceThreshold() || distance < Math.abs(dy) * swipeDistanceRatio) return;
    event.preventDefault();
    go(dx < 0 ? 1 : -1);
  }

  function handleSwipePointerCancel(event) {
    if (!swipeGesture || event.pointerId !== swipeGesture.pointerId) return;
    swipeGesture = null;
  }

  function canStartSwipe(event) {
    if (!canSwipeNavigate || event.isPrimary === false) return false;
    if (!['touch', 'pen'].includes(event.pointerType)) return false;
    const target = event.target instanceof Element ? event.target : null;
    return Boolean(target && !isSwipeBlockedTarget(target));
  }

  function isSwipeBlockedTarget(target) {
    return Boolean(target.closest([
      '[data-presso-chrome]',
      '[data-action]',
      'a[href]',
      'button',
      'input',
      'textarea',
      'select',
      'iframe',
      'video',
      'audio',
      'canvas',
      'pre',
      'code',
      '[contenteditable]'
    ].join(',')));
  }

  function swipeDistanceThreshold() {
    const viewportWidth = window.visualViewport?.width ?? window.innerWidth;
    return Math.max(swipeMinDistance, Math.min(swipeMaxDistance, viewportWidth * 0.12));
  }

  document.addEventListener('keydown', (event) => {
    if (document.querySelector('[data-rehearsal][open]')) return;
    if (event.key === ' ' && event.target instanceof Element && event.target.closest('[data-control-row="rehearsal"] button')) return;
    if (isEditOpen()) {
      if (trapEditFocus(event)) return;
      if ((event.metaKey || event.ctrlKey) && ['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault();
        setEditTab(['body', 'notes', 'layout', 'metadata'][Number(event.key) - 1]);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isEditHelpOpen()) {
          setEditHelp(false);
          return;
        }
        closeSlideEditor();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveSlideEditor();
        return;
      }
      if (event.target instanceof Element && event.target.matches('[data-edit-layout-custom-input]') && event.key === 'Enter') {
        event.preventDefault();
        selectCustomEditLayout();
        return;
      }
      if (event.target instanceof Element && event.target.closest('[data-edit-tab]')) {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          moveEditTab(1);
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          moveEditTab(-1);
        }
        if (event.key === 'Home') {
          event.preventDefault();
          setEditTab('body');
        }
        if (event.key === 'End') {
          event.preventDefault();
          setEditTab('metadata');
        }
      }
      if (event.target instanceof Element && event.target.closest('[data-edit-layout-option]')) {
        if (['ArrowRight', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          moveEditLayoutOption(1);
        }
        if (['ArrowLeft', 'ArrowUp'].includes(event.key)) {
          event.preventDefault();
          moveEditLayoutOption(-1);
        }
        if (event.key === 'Home') {
          event.preventDefault();
          focusEditLayoutOption(0);
        }
        if (event.key === 'End') {
          event.preventDefault();
          focusEditLayoutOption(-1);
        }
      }
      return;
    }
    if (isEditableTarget(event.target)) return;
    if (event.key === 'Home') {
      if (!canNavigateSlides) return;
      event.preventDefault();
      setIndex(0, 'local', 0, 'jump');
    }
    if (event.key === 'End') {
      if (!canNavigateSlides) return;
      event.preventDefault();
      setIndex(slideCount - 1, 'local', 0, 'jump');
    }
    if (['ArrowRight', 'PageDown', ' '].includes(event.key)) {
      if (!canNavigateSlides) return;
      event.preventDefault();
      go(1);
    }
    if (['ArrowLeft', 'PageUp'].includes(event.key)) {
      if (!canNavigateSlides) return;
      event.preventDefault();
      go(-1);
    }
    if (event.key === 'f') {
      if (!(canDirectFullscreen || canRemoteControlFullscreen)) return;
      event.preventDefault();
      requestPresentationFullscreen();
    }
    if (event.key === 'p') {
      event.preventDefault();
      openRoute('presenter');
    }
    if (event.key === 'n') {
      if (!(mode === 'deck' || mode === 'embed')) return;
      event.preventDefault();
      toggleNotes();
    }
    if (event.key === '?') {
      event.preventDefault();
      toggleShortcuts();
    }
    if (event.key === 'Escape') toggleShortcuts(false);
  });

  document.addEventListener('fullscreenchange', () => {
    document.body.dataset.fullscreen = document.fullscreenElement ? 'true' : 'false';
    updateDeckSlideScale();
    if (canDirectFullscreen) {
      presentationFullscreen = Boolean(document.fullscreenElement);
      hideFullscreenPrompt();
      updateFullscreenViews();
      postState(index, { fullscreen: presentationFullscreen });
    }
  });

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const action = target?.closest('[data-action]')?.dataset.action;
    if (action === 'wake-lock') {
      event.preventDefault();
      toggleWakeLock();
      return;
    }
    if (action === 'next') go(1);
    if (action === 'prev') go(-1);
    if (action === 'notes') toggleNotes();
    if (action === 'fullscreen') requestPresentationFullscreen();
    if (action === 'fullscreen-confirm') {
      if (fullscreenDialogMode === 'exit') exitFullscreen();
      else enterFullscreen();
    }
    if (action === 'fullscreen-dismiss') hideFullscreenPrompt();
    if (action === 'controller-open') showControllerPopover();
    if (action === 'controller-close') hideControllerPopover();
    if (action === 'controller-url-select') {
      const input = target?.closest('input[data-action="controller-url-select"]');
      if (input instanceof HTMLInputElement) selectControllerUrl(input.value, true);
    }
    if (action === 'controller-url-open') {
      const link = target?.closest('a[data-action="controller-url-open"]');
      if (link instanceof HTMLAnchorElement && link.dataset.controllerOpenUrl) selectControllerUrl(link.dataset.controllerOpenUrl, true);
    }
    if (action === 'presenter') openRoute('presenter');
    if (action === 'control') openRoute('control');
    if (action === 'shortcuts') toggleShortcuts();
    if (action === 'shortcuts-close') toggleShortcuts(false);
    if (action === 'edit-new-slide') createSlideFromEditor();
    if (action === 'edit-cancel') closeSlideEditor();
    if (action === 'edit-help') {
      setEditTab('metadata', false);
      setEditHelp(true);
    }
    if (action === 'edit-help-close') setEditHelp(false);
    if (action === 'edit-layout') {
      const option = target?.closest('[data-edit-layout-option]');
      if (option instanceof HTMLElement && option.dataset.editLayoutOption) selectEditLayout(option.dataset.editLayoutOption);
    }
    if (action === 'edit-layout-custom') selectCustomEditLayout();
    if (action === 'font-plus') setPresenterNotesSize(presenterNotesSize + presenterNotesStepPx);
    if (action === 'font-minus') setPresenterNotesSize(presenterNotesSize - presenterNotesStepPx);
    if (action === 'timer-reset') resetPresenterTimer();
    if (action === 'teleprompter-toggle') toggleTeleprompter();
    if (action === 'teleprompter-pause') toggleTeleprompterPause();
    if (action === 'teleprompter-slower') setTeleprompterWpm(teleprompterWpm - teleprompterStepWpm);
    if (action === 'teleprompter-faster') setTeleprompterWpm(teleprompterWpm + teleprompterStepWpm);
    if (action === 'teleprompter-reset') resetTeleprompterScroll();
    const tab = target?.closest('[data-edit-tab]');
    if (tab instanceof HTMLElement && tab.dataset.editTab) {
      event.preventDefault();
      setEditTab(tab.dataset.editTab);
    }
  });

  document.addEventListener('dblclick', (event) => {
    if (!canEditSlides || isEditableTarget(event.target) || rehearsal?.capturing) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest('.presso-slide.is-active')) return;
    event.preventDefault();
    openSlideEditor();
  });

  document.addEventListener('submit', (event) => {
    const form = event.target instanceof Element ? event.target.closest('[data-edit-form]') : null;
    if (!form) return;
    event.preventDefault();
    saveSlideEditor();
  });

  document.addEventListener('pointerdown', handleSwipePointerDown);
  document.addEventListener('pointerup', handleSwipePointerUp);
  document.addEventListener('pointercancel', handleSwipePointerCancel);

  document.addEventListener('scroll', (event) => {
    if (event.target === currentNotesElement()) updateNotesProgress();
  }, true);

  window.addEventListener('hashchange', () => {
    const next = parseHashState(location.hash);
    if (next) setIndex(next.index, 'local', next.buildStep ?? 0, 'jump');
  });
  window.addEventListener('resize', () => {
    updateDeckSlideScale();
    updatePresenterPreviewScales();
  });
  window.addEventListener('load', updateDeckSlideScale);
  window.visualViewport?.addEventListener('resize', updateDeckSlideScale);

  channel?.addEventListener('message', (event) => {
    if (canNavigateSlides && Number.isFinite(Number(event.data.index))) {
      setIndex(Number(event.data.index), 'remote', event.data.buildStep ?? 0, event.data.nav);
    }
  });
  setSyncStatus(serverSync ? 'Connecting' : 'Local');
  updateDeckSlideScale();
  if (canNavigateSlides) setIndex(index, 'init', buildStep);
  openPendingSlideEditor();
  updateFullscreenViews();
  updateTeleprompterViews();
  handleWakeLockUnavailable();
  if (serverSync && initialHashState && (mode === 'deck' || mode === 'embed')) {
    postState(index, { buildStep, nav: 'jump' }).finally(connectServerEvents);
  } else {
    connectServerEvents();
  }
  if (serverSync) window.addEventListener('online', connectServerEvents);
  if (mode === 'presenter') {
    window.setInterval(updatePresenterTimer, 1000);
  }
  if (config.rehearsalDeckId) {
    import('./presso-rehearsal.js').then(({ setupRehearsal }) => {
      rehearsal = setupRehearsal(config.rehearsalDeckId, slideMetadata, () => index);
      if (receivedState) rehearsal.enableCapture();
    }).catch(() => {
      document.querySelector('[data-rehearsal-status]').textContent = 'Rehearsal controls could not load.';
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (wakeLockRequested && document.visibilityState === 'visible' && !isWakeLockActive()) requestWakeLock();
  });

  function parseHashState(hash) {
    const match = hash.match(/^#\/(\d+)(?:\/(\d+))?$/);
    return match ? {
      buildStep: match[2] === undefined ? 0 : Number(match[2]),
      index: Number(match[1])
    } : undefined;
  }

  function stateHash(slideIndex, step) {
    return step > 0 ? `#/${slideIndex}/${step}` : `#/${slideIndex}`;
  }

  function secondsToClock(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = String(seconds % 60).padStart(2, '0');
    if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${secs}`;
    return `${minutes}:${secs}`;
  }

  function parseClock(value) {
    if (!value) return undefined;
    const parts = value.split(':').map(Number);
    if (parts.some((part) => Number.isNaN(part))) return undefined;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return undefined;
  }

  function formatDelta(seconds) {
    if (seconds === 0) return 'On time';
    const sign = seconds > 0 ? '+' : '-';
    return sign + secondsToClock(Math.abs(seconds));
  }

  function clampNumber(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function clampIndex(value) {
    const numeric = Math.trunc(Number(value));
    const max = Math.max(0, slideCount - 1);
    if (!Number.isFinite(numeric)) return 0;
    return Math.min(max, Math.max(0, numeric));
  }

  function clampBuildStep(value, slideIndex) {
    const numeric = Math.trunc(Number(value));
    const max = slideBuildSteps(slideIndex);
    if (!Number.isFinite(numeric)) return 0;
    return Math.min(max, Math.max(0, numeric));
  }

  function slideBuildSteps(slideIndex) {
    const metadataSteps = Number(slideMetadata[slideIndex]?.buildSteps);
    let highest = Number.isSafeInteger(metadataSteps) && metadataSteps > 0 ? metadataSteps : 0;
    for (const item of slides[slideIndex]?.querySelectorAll(buildItemSelector) ?? []) {
      highest = Math.max(highest, buildStepValue(item.dataset.buildStep), buildStepValue(item.dataset.buildUntil));
    }
    return highest;
  }

  function buildStepValue(value) {
    const step = Number(value);
    return Number.isSafeInteger(step) && step > 0 ? step : 0;
  }

  function progressPercent(value) {
    if (slideCount <= 1) return 0;
    return (clampIndex(value) / (slideCount - 1)) * 100;
  }

  function renderQrCode(target, text) {
    try {
      const modules = createQrModules(text);
      const quiet = 4;
      const size = modules.length + quiet * 2;
      const path = modules.map((row, y) => row
        .map((dark, x) => dark ? `M${x + quiet} ${y + quiet}h1v1h-1z` : '')
        .join('')).join('');
      target.innerHTML = `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#111" d="${path}"/></svg>`;
    } catch {
      target.textContent = text;
    }
  }

  function createQrModules(text) {
    const version = 5;
    const size = 21 + (version - 1) * 4;
    const dataCodewords = 108;
    const eccCodewords = 26;
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > 106) throw new Error('QR value is too long.');

    const data = makeQrDataCodewords(bytes, dataCodewords);
    const ecc = reedSolomonRemainder(data, reedSolomonDivisor(eccCodewords));
    const codewords = [...data, ...ecc];
    const modules = Array.from({ length: size }, () => Array(size).fill(false));
    const reserved = Array.from({ length: size }, () => Array(size).fill(false));
    const setFunction = (x, y, dark) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      modules[y][x] = dark;
      reserved[y][x] = true;
    };

    drawFinder(modules, reserved, setFunction, 0, 0);
    drawFinder(modules, reserved, setFunction, size - 7, 0);
    drawFinder(modules, reserved, setFunction, 0, size - 7);
    drawAlignment(setFunction, 30, 30);
    for (let i = 8; i < size - 8; i++) {
      setFunction(i, 6, i % 2 === 0);
      setFunction(6, i, i % 2 === 0);
    }
    setFunction(8, 4 * version + 9, true);
    drawFormatBits(setFunction, size, 0);

    const bits = codewords.flatMap((value) => Array.from({ length: 8 }, (_bit, i) => Boolean((value >>> (7 - i)) & 1)));
    let bitIndex = 0;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right--;
      for (let vert = 0; vert < size; vert++) {
        const y = upward ? size - 1 - vert : vert;
        for (let offset = 0; offset < 2; offset++) {
          const x = right - offset;
          if (reserved[y][x]) continue;
          let dark = bitIndex < bits.length ? bits[bitIndex++] : false;
          if ((x + y) % 2 === 0) dark = !dark;
          modules[y][x] = dark;
        }
      }
      upward = !upward;
    }
    drawFormatBits(setFunction, size, formatBits(1, 0));
    return modules;
  }

  function drawFinder(_modules, _reserved, setFunction, x, y) {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        const dark = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6 &&
          (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
        setFunction(xx, yy, dark);
      }
    }
  }

  function drawAlignment(setFunction, x, y) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        setFunction(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  function drawFormatBits(setFunction, size, bits) {
    for (let i = 0; i <= 5; i++) setFunction(8, i, bit(bits, i));
    setFunction(8, 7, bit(bits, 6));
    setFunction(8, 8, bit(bits, 7));
    setFunction(7, 8, bit(bits, 8));
    for (let i = 9; i < 15; i++) setFunction(14 - i, 8, bit(bits, i));
    for (let i = 0; i < 8; i++) setFunction(size - 1 - i, 8, bit(bits, i));
    for (let i = 8; i < 15; i++) setFunction(8, size - 15 + i, bit(bits, i));
  }

  function makeQrDataCodewords(bytes, dataCodewords) {
    const bits = [0, 1, 0, 0];
    appendBits(bits, bytes.length, 8);
    bytes.forEach((value) => appendBits(bits, value, 8));
    const capacity = dataCodewords * 8;
    appendBits(bits, 0, Math.min(4, capacity - bits.length));
    while (bits.length % 8) bits.push(0);
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      codewords.push(bits.slice(i, i + 8).reduce((value, next) => (value << 1) | Number(next), 0));
    }
    for (let pad = 0xec; codewords.length < dataCodewords; pad ^= 0xfd) codewords.push(pad);
    return codewords;
  }

  function appendBits(bits, value, length) {
    for (let i = length - 1; i >= 0; i--) bits.push(Boolean((value >>> i) & 1));
  }

  function reedSolomonDivisor(degree) {
    const result = Array(degree).fill(0);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) {
        result[j] = gfMultiply(result[j], root);
        if (j + 1 < degree) result[j] ^= result[j + 1];
      }
      root = gfMultiply(root, 2);
    }
    return result;
  }

  function reedSolomonRemainder(data, divisor) {
    const result = Array(divisor.length).fill(0);
    data.forEach((value) => {
      const factor = value ^ result.shift();
      result.push(0);
      divisor.forEach((coefficient, i) => {
        result[i] ^= gfMultiply(coefficient, factor);
      });
    });
    return result;
  }

  function gfMultiply(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function formatBits(errorCorrectionLevel, mask) {
    const data = (errorCorrectionLevel << 3) | mask;
    let remainder = data;
    for (let i = 0; i < 10; i++) {
      remainder = (remainder << 1) ^ (((remainder >>> 9) & 1) ? 0x537 : 0);
    }
    return ((data << 10) | (remainder & 0x3ff)) ^ 0x5412;
  }

  function bit(value, index) {
    return Boolean((value >>> index) & 1);
  }

})();
