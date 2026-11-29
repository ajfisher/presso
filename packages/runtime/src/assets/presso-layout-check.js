(() => {
  if (window !== window.top) return;
  const identities = new WeakMap();
  const authoredHidden = new WeakSet();
  let nextIdentity = 0;
  const omitted = '[data-check="off"], [aria-hidden="true"], [data-build-visible="false"], [hidden]';
  const svgResources = 'svg :is(defs, clipPath, mask, pattern, marker, symbol, metadata)';
  const headingSelector = 'h1, h2, h3, h4, h5, h6';

  document.addEventListener('readystatechange', () => {
    if (document.readyState !== 'interactive') return;
    // The deck runtime also sets aria-hidden as the build state changes.
    for (const element of document.querySelectorAll('.presso-slide [aria-hidden="true"]')) authoredHidden.add(element);
  });

  function describe(element, includeText = true) {
    const tag = element instanceof SVGElement && element.localName !== 'svg' ? `svg ${element.localName}` : element.localName;
    const id = element.id ? `#${element.id}` : '';
    const classes = Array.from(element.classList).slice(0, 3).map((name) => `.${name}`).join('');
    const text = includeText ? element.textContent.trim().replace(/\s+/g, ' ').slice(0, 40) : '';
    return `${tag}${id}${classes}${text ? ` ${JSON.stringify(text)}` : ''}`;
  }

  const unbounded = { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity };

  function collectVisibleElements(root) {
    const entries = [];
    const excluded = [];
    function visit(element, clip) {
      const style = getComputedStyle(element);
      if (style.display === 'none' || element.matches(svgResources)) return;
      if (element.matches(omitted) || authoredHidden.has(element) || style.contentVisibility === 'hidden' || Number(style.opacity) === 0) {
        excluded.push(element);
        return;
      }

      const box = element.getBoundingClientRect();
      const svgGraphic = element instanceof SVGGraphicsElement;
      const groupsGraphics = svgGraphic && ['g', 'a', 'switch'].includes(element.localName);
      const hasSize = svgGraphic ? box.width || box.height : box.width && box.height;
      const visible = style.visibility === 'visible';
      const rect = visible && hasSize ? intersect(box, clip) : undefined;

      const clipsChildren = style.display !== 'contents' && (element instanceof HTMLElement || element instanceof SVGSVGElement || element.localName === 'foreignObject');
      const childClip = clipsChildren && (style.overflowX !== 'visible' || style.overflowY !== 'visible') ? {
        left: style.overflowX === 'visible' ? clip.left : Math.max(clip.left, box.left),
        right: style.overflowX === 'visible' ? clip.right : Math.min(clip.right, box.right),
        top: style.overflowY === 'visible' ? clip.top : Math.max(clip.top, box.top),
        bottom: style.overflowY === 'visible' ? clip.bottom : Math.min(clip.bottom, box.bottom)
      } : clip;

      const entry = { element, rect, display: style.display, childClip };
      if (rect || visible && groupsGraphics) entries.push(entry);
      let childBounds;
      for (const child of element.children) childBounds = union(childBounds, visit(child, childClip));
      if (!childBounds && (!visible || (!hasSize && style.display !== 'contents' && !groupsGraphics && !element.textContent.trim()))) {
        excluded.push(element);
      }
      // A graphics group's native box includes hidden children, so use eligible painted geometry.
      if (groupsGraphics) entry.rect = childBounds;
      return union(entry.rect, childBounds);
    }

    for (const element of root.children) visit(element, unbounded);
    return { entries: entries.filter(({ rect }) => rect), excluded };
  }

  function intersect(box, clip) {
    const left = Math.max(box.left, clip.left);
    const right = Math.min(box.right, clip.right);
    const top = Math.max(box.top, clip.top);
    const bottom = Math.min(box.bottom, clip.bottom);
    if (right < left || bottom < top || (right === left && box.width) || (bottom === top && box.height)) return;
    return { left, right, top, bottom };
  }

  function union(first, second) {
    if (!first || !second) return first ?? second;
    return {
      left: Math.min(first.left, second.left), right: Math.max(first.right, second.right),
      top: Math.min(first.top, second.top), bottom: Math.max(first.bottom, second.bottom)
    };
  }

  function record(element, finding) {
    if (!identities.has(element)) identities.set(element, ++nextIdentity);
    return { node: identities.get(element), finding };
  }

  function outsideSlide(rect, slide, scaleX, scaleY) {
    const edges = [
      { edge: 'left', pixels: (slide.left - rect.left) / scaleX },
      { edge: 'right', pixels: (rect.right - slide.right) / scaleX },
      { edge: 'top', pixels: (slide.top - rect.top) / scaleY },
      { edge: 'bottom', pixels: (rect.bottom - slide.bottom) / scaleY }
    ];
    return edges.reduce((largest, edge) => edge.pixels > largest.pixels ? edge : largest);
  }

  function headingOverlap(element, rect, headings, scaleX, scaleY, tolerance) {
    for (const { rect: heading, element: label } of headings ?? []) {
      if (label === element || (element.matches(headingSelector) && (element.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING))) continue;
      const width = (Math.min(rect.right, heading.right) - Math.max(rect.left, heading.left)) / scaleX;
      const height = (Math.min(rect.bottom, heading.bottom) - Math.max(rect.top, heading.top)) / scaleY;
      const pixels = Math.min(width, height);
      if (pixels > tolerance) return { heading: describe(label, false), pixels };
    }
  }

  function bodyOverflow(body, entries, excluded, scaleX, scaleY, tolerance) {
    const { width, height } = scrollOverflow(body);
    if (width <= tolerance && height <= tolerance) return;

    let visibleWidth = width;
    let visibleHeight = height;
    if (excluded.length) {
      const rect = body.getBoundingClientRect();
      const left = rect.left + body.clientLeft * scaleX;
      const right = left + body.clientWidth * scaleX;
      const top = rect.top + body.clientTop * scaleY;
      const bottom = top + body.clientHeight * scaleY;
      const viewport = { left, right, bottom, top };
      let bounds = viewport;
      const range = document.createRange();
      for (const entry of [{ element: body, childClip: unbounded }, ...entries]) {
        bounds = union(bounds, entry.rect);
        if (!(entry.element instanceof HTMLElement)) continue;
        for (const node of entry.element.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
          range.selectNodeContents(node);
          bounds = union(bounds, intersect(range.getBoundingClientRect(), entry.childClip));
        }
      }
      // Keep the actual positions of visible boxes and use native scroll bounds for generated content and margins.
      const overflow = getComputedStyle(body).direction === 'rtl' ? left - bounds.left : bounds.right - right;
      const withoutExcluded = scrollWithoutExcluded(body, excluded, viewport, scaleX, scaleY);
      visibleWidth = Math.min(width, Math.max(overflow / scaleX, withoutExcluded.width));
      visibleHeight = Math.min(height, Math.max((bounds.bottom - bottom) / scaleY, withoutExcluded.height));
    }
    const pixels = Math.max(visibleWidth, visibleHeight);
    if (pixels > tolerance) return { dimension: visibleHeight >= visibleWidth ? 'height' : 'width', pixels };
  }

  function scrollOverflow(body) {
    return { width: body.scrollWidth - body.clientWidth, height: body.scrollHeight - body.clientHeight };
  }

  function scrollWithoutExcluded(body, excluded, viewport, scaleX, scaleY) {
    const hidden = new Set();
    const placeholders = [];
    const pseudoAttribute = 'data-presso-check-hide-pseudo';
    const positionedPseudos = [];
    const rtl = getComputedStyle(body).direction === 'rtl';
    const outOfFlow = (position) => position === 'absolute' || position === 'fixed';
    let excludedWidth = 0;
    let excludedHeight = 0;
    for (const element of excluded) {
      if (!element.style) continue;
      const style = getComputedStyle(element);
      if (outOfFlow(style.position) || style.display === 'contents') {
        hidden.add(element);
        continue;
      }
      const box = element.getBoundingClientRect();
      const horizontal = rtl ? viewport.left - box.left : box.right - viewport.right;
      const margin = Number.parseFloat(rtl ? style.marginLeft : style.marginRight) || 0;
      const width = Math.max(0, Math.round(horizontal / scaleX + margin));
      const height = Math.max(0, Math.round((box.bottom - viewport.bottom) / scaleY + (Number.parseFloat(style.marginBottom) || 0)));
      excludedWidth = Math.max(excludedWidth, width);
      excludedHeight = Math.max(excludedHeight, height);
      placeholders.push({ element, width, height });
      // A positioned descendant or pseudo-element can escape clipping when its containing block is outside this subtree.
      for (const child of [element, ...element.querySelectorAll('*')]) {
        if (!child.style) continue;
        if (child !== element && outOfFlow(getComputedStyle(child).position)) {
          hidden.add(child);
          continue;
        }
        const pseudos = ['before', 'after'].filter((name) => {
          const pseudo = getComputedStyle(child, '::' + name);
          return pseudo.content !== 'none' && pseudo.content !== 'normal' && outOfFlow(pseudo.position);
        });
        if (pseudos.length) positionedPseudos.push([child, pseudos.join(' '), child.getAttribute(pseudoAttribute)]);
      }
    }

    const styles = new Map([...placeholders.map(({ element }) => element), ...hidden]
      .map((element) => [element, element.getAttribute('style')]));
    try {
      for (const [element, pseudos] of positionedPseudos) element.setAttribute(pseudoAttribute, pseudos);
      for (const { element } of placeholders) {
        element.style.setProperty('overflow', 'clip', 'important');
        element.style.setProperty('overflow-clip-margin', '0px', 'important');
      }
      for (const element of hidden) element.style.setProperty('display', 'none', 'important');
      const preserved = scrollOverflow(body);

      // Keep flow space even for oversized placeholders. Count native overflow past their own boxes.
      const maskedWidth = excludedWidth > 0 && preserved.width <= excludedWidth;
      const maskedHeight = excludedHeight > 0 && preserved.height <= excludedHeight;
      if (!maskedWidth && !maskedHeight) return preserved;

      // A smaller independent overflow can be masked by an excluded box reaching farther.
      for (const { element, width, height } of placeholders) {
        if ((maskedWidth && width > 0) || (maskedHeight && height > 0)) element.style.setProperty('display', 'none', 'important');
      }
      const separate = scrollOverflow(body);
      return { width: maskedWidth ? separate.width : preserved.width, height: maskedHeight ? separate.height : preserved.height };
    } finally {
      for (const [element, , value] of positionedPseudos) {
        if (value === null) element.removeAttribute(pseudoAttribute);
        else element.setAttribute(pseudoAttribute, value);
      }
      for (const [element, style] of styles) {
        if (style === null) element.removeAttribute('style');
        else element.setAttribute('style', style);
      }
    }
  }

  globalThis.pressoCheckLayout = (tolerance) => {
    const slide = document.querySelector('.presso-slide.is-active');
    const body = slide?.querySelector(':scope > .presso-slide-body');
    if (!body || slide.matches(omitted) || body.matches(omitted)) return [];
    const slideRect = slide.getBoundingClientRect();
    const scaleX = slideRect.width / slide.offsetWidth || 1;
    const scaleY = slideRect.height / slide.offsetHeight || 1;
    const { entries, excluded } = collectVisibleElements(body);
    const findings = [];
    const headings = new Map();
    for (const entry of entries) {
      if (!entry.element.matches(headingSelector)) continue;
      const parent = entry.element.parentElement;
      if (!headings.has(parent)) headings.set(parent, []);
      headings.get(parent).push(entry);
    }

    const overflow = bodyOverflow(body, entries, excluded, scaleX, scaleY, tolerance);
    if (overflow) findings.push(record(body, { kind: 'body-overflow', element: 'slide body', ...overflow }));
    const offenders = new Set();
    for (const { element, rect, display } of entries) {
      let ancestor = element.parentElement;
      while (ancestor !== body && !offenders.has(ancestor)) ancestor = ancestor.parentElement;
      if (offenders.has(ancestor)) continue;
      const outside = outsideSlide(rect, slideRect, scaleX, scaleY);
      if (outside.pixels > tolerance) {
        findings.push(record(element, { kind: 'outside', element: describe(element), ...outside }));
        offenders.add(element);
        continue;
      }
      if (display === 'inline') continue;
      const overlap = headingOverlap(element, rect, headings.get(element.parentElement), scaleX, scaleY, tolerance);
      if (overlap) {
        findings.push(record(element, { kind: 'heading-overlap', element: describe(element), ...overlap }));
        offenders.add(element);
      }
    }
    return findings;
  };
})();
