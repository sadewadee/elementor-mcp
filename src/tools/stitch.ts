import { resolveSiteKey, createClient } from './sites.js';
import { handleSitesCapabilities } from './sites.js';
import { handlePagesCreate } from './pages.js';
import type { AppConfig, ElementorElement, SiteCapabilities } from '../types.js';

// --- Types ---

export interface TraceEntry {
  source_tag: string;
  source_classes: string[];
  action: 'exact' | 'approximate' | 'fallback_html' | 'skipped' | 'container';
  target_widget: string;
  settings_applied: string[];
  notes: string[];
}

export interface StitchReport {
  total_elements: number;
  compatible: number;
  approximate: number;
  fallback_html: number;
  skipped: number;
  pro_required: string[];
  warnings: StitchWarning[];
  trace: TraceEntry[];
}

export interface StitchWarning {
  element: string;
  action: 'compatible' | 'approximate' | 'fallback_html' | 'skipped';
  reason: string;
}

export interface StitchResult {
  elementor_data: ElementorElement[];
  report: StitchReport;
}

// --- Widget Mapping ---

interface WidgetMapping {
  widgetType: string;
  isExact: boolean;
  proRequired: boolean;
  alternatives?: string[];
}

const HTML_TO_WIDGET_MAP: Record<string, WidgetMapping> = {
  // Headings
  h1: { widgetType: 'heading', isExact: true, proRequired: false },
  h2: { widgetType: 'heading', isExact: true, proRequired: false },
  h3: { widgetType: 'heading', isExact: true, proRequired: false },
  h4: { widgetType: 'heading', isExact: true, proRequired: false },
  h5: { widgetType: 'heading', isExact: true, proRequired: false },
  h6: { widgetType: 'heading', isExact: true, proRequired: false },
  // Text
  p: { widgetType: 'text-editor', isExact: true, proRequired: false },
  span: { widgetType: 'text-editor', isExact: false, proRequired: false },
  blockquote: { widgetType: 'text-editor', isExact: false, proRequired: false },
  pre: { widgetType: 'html', isExact: false, proRequired: false },
  code: { widgetType: 'html', isExact: false, proRequired: false },
  // Inline formatting — these are handled as part of parent innerHTML, not standalone
  strong: { widgetType: 'text-editor', isExact: false, proRequired: false },
  em: { widgetType: 'text-editor', isExact: false, proRequired: false },
  // Media
  img: { widgetType: 'image', isExact: true, proRequired: false },
  figure: { widgetType: 'image', isExact: false, proRequired: false },
  video: { widgetType: 'video', isExact: true, proRequired: false },
  // Interactive
  button: { widgetType: 'button', isExact: true, proRequired: false },
  a: { widgetType: 'button', isExact: false, proRequired: false, alternatives: ['text-editor'] },
  // Lists
  ul: { widgetType: 'icon-list', isExact: false, proRequired: false, alternatives: ['text-editor'] },
  ol: { widgetType: 'icon-list', isExact: false, proRequired: false, alternatives: ['text-editor'] },
  // Embeds
  iframe: { widgetType: 'html', isExact: true, proRequired: false },
  table: { widgetType: 'html', isExact: false, proRequired: false },
  svg: { widgetType: 'html', isExact: false, proRequired: false },
  canvas: { widgetType: 'html', isExact: false, proRequired: false },
  // Pro
  form: { widgetType: 'form', isExact: true, proRequired: true },
  nav: { widgetType: 'nav-menu', isExact: true, proRequired: true },
  // Separators
  hr: { widgetType: 'divider', isExact: true, proRequired: false },
  // Containers
  div: { widgetType: 'container', isExact: true, proRequired: false },
  section: { widgetType: 'container', isExact: true, proRequired: false },
  header: { widgetType: 'container', isExact: true, proRequired: false },
  footer: { widgetType: 'container', isExact: true, proRequired: false },
  main: { widgetType: 'container', isExact: true, proRequired: false },
  article: { widgetType: 'container', isExact: true, proRequired: false },
  aside: { widgetType: 'container', isExact: true, proRequired: false },
};

const SELF_CLOSING_TAGS = new Set([
  'img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'area', 'base', 'col', 'embed', 'wbr',
]);

// --- CSS Parsing ---

interface ParsedStyles {
  [property: string]: string;
}

interface CSSRuleMap {
  tagRules: Record<string, ParsedStyles>;
  classRules: Record<string, ParsedStyles>;
  idRules: Record<string, ParsedStyles>;
}

function parseInlineStyles(styleStr: string): ParsedStyles {
  const styles: ParsedStyles = {};
  if (!styleStr) return styles;

  const declarations = styleStr.split(';').filter(Boolean);
  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.substring(0, colonIdx).trim();
    const value = decl.substring(colonIdx + 1).trim();
    if (prop && value) {
      styles[prop] = value;
    }
  }
  return styles;
}

function parseCSSString(css: string): CSSRuleMap {
  const rules: CSSRuleMap = { tagRules: {}, classRules: {}, idRules: {} };
  if (!css) return rules;

  // Remove comments
  const cleaned = css.replace(/\/\*[\s\S]*?\*\//g, '');

  // Match rule blocks: selector { declarations }
  const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleRegex.exec(cleaned)) !== null) {
    const selectorGroup = match[1].trim();
    const declarations = parseInlineStyles(match[2]);

    // Handle comma-separated selectors
    const selectors = selectorGroup.split(',').map((s) => s.trim());
    for (const selector of selectors) {
      if (selector.startsWith('#')) {
        const id = selector.slice(1).split(/[\s:.>+~[]/)[0];
        rules.idRules[id] = { ...(rules.idRules[id] || {}), ...declarations };
      } else if (selector.startsWith('.')) {
        const cls = selector.slice(1).split(/[\s:.>+~[]/)[0];
        rules.classRules[cls] = { ...(rules.classRules[cls] || {}), ...declarations };
      } else {
        const tag = selector.split(/[\s:.>+~#[]/)[0].toLowerCase();
        if (tag) {
          rules.tagRules[tag] = { ...(rules.tagRules[tag] || {}), ...declarations };
        }
      }
    }
  }

  return rules;
}

function resolveStyles(
  element: ParsedHTMLElement,
  cssRules: CSSRuleMap
): ParsedStyles {
  // Layer: tag < class < id < inline (later layers override)
  let merged: ParsedStyles = {};

  // Tag-level styles
  const tagStyles = cssRules.tagRules[element.tag];
  if (tagStyles) merged = { ...merged, ...tagStyles };

  // Class-level styles
  const classes = (element.attributes.class || '').split(/\s+/).filter(Boolean);
  for (const cls of classes) {
    const classStyles = cssRules.classRules[cls];
    if (classStyles) merged = { ...merged, ...classStyles };
  }

  // ID-level styles
  if (element.attributes.id) {
    const idStyles = cssRules.idRules[element.attributes.id];
    if (idStyles) merged = { ...merged, ...idStyles };
  }

  // Inline styles (highest specificity)
  const inlineStyles = parseInlineStyles(element.attributes.style || '');
  merged = { ...merged, ...inlineStyles };

  return merged;
}

function parseValueWithUnit(value: string): { size: number; unit: string } | null {
  const match = value.match(/^(-?\d+(?:\.\d+)?)\s*(px|em|rem|%|vw|vh|pt)?$/);
  if (!match) return null;
  return {
    size: parseFloat(match[1]),
    unit: match[2] || 'px',
  };
}

function mapCssToElementorSettings(
  styles: ParsedStyles,
  isContainer: boolean
): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  const settingsApplied: string[] = [];

  // Spacing
  for (const prop of ['margin', 'padding'] as const) {
    if (styles[prop]) {
      const parts = styles[prop].split(/\s+/);
      const parsed = parts.map(parseValueWithUnit).filter(Boolean);
      if (parsed.length >= 1) {
        const unit = parsed[0]!.unit;
        settings[prop] = {
          top: String(parsed[0]!.size),
          right: String((parsed[1] ?? parsed[0])!.size),
          bottom: String((parsed[2] ?? parsed[0])!.size),
          left: String((parsed[3] ?? parsed[1] ?? parsed[0])!.size),
          unit,
          isLinked: false,
        };
        settingsApplied.push(prop);
      }
    }
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const key = `${prop}-${side}`;
      if (styles[key]) {
        const parsed = parseValueWithUnit(styles[key]);
        if (parsed) {
          if (!settings[prop]) {
            settings[prop] = { top: '0', right: '0', bottom: '0', left: '0', unit: parsed.unit, isLinked: false };
          }
          (settings[prop] as Record<string, string>)[side] = String(parsed.size);
          settingsApplied.push(key);
        }
      }
    }
  }

  // Colors
  if (styles['background-color']) {
    settings['background_color'] = styles['background-color'];
    settingsApplied.push('background_color');
  }
  if (styles['color']) {
    settings['color'] = styles['color'];
    settingsApplied.push('color');
  }

  // Background image
  if (styles['background-image']) {
    const urlMatch = styles['background-image'].match(/url\(['"]?([^'"()]+)['"]?\)/);
    if (urlMatch) {
      settings['background_background'] = 'classic';
      settings['background_image'] = { url: urlMatch[1], id: '' };
      settingsApplied.push('background_image');
    }
  }

  // Background gradient
  if (styles['background']?.includes('linear-gradient') || styles['background-image']?.includes('linear-gradient')) {
    const bgVal = styles['background'] || styles['background-image'] || '';
    settings['background_background'] = 'gradient';
    // Extract first color as primary
    const colorMatch = bgVal.match(/(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\)|[a-z]+)/g);
    if (colorMatch && colorMatch.length >= 2) {
      settings['background_color'] = colorMatch[0];
      settings['background_color_b'] = colorMatch[1];
    }
    settingsApplied.push('background_gradient');
  }

  // Typography — with the critical 'custom' flag
  let hasTypography = false;

  if (styles['font-size']) {
    const parsed = parseValueWithUnit(styles['font-size']);
    if (parsed) {
      settings['typography_font_size'] = { size: parsed.size, unit: parsed.unit };
      hasTypography = true;
      settingsApplied.push('typography_font_size');
    }
  }
  if (styles['font-family']) {
    settings['typography_font_family'] = styles['font-family'].replace(/['"]/g, '');
    hasTypography = true;
    settingsApplied.push('typography_font_family');
  }
  if (styles['font-weight']) {
    settings['typography_font_weight'] = styles['font-weight'];
    hasTypography = true;
    settingsApplied.push('typography_font_weight');
  }
  if (styles['line-height']) {
    const parsed = parseValueWithUnit(styles['line-height']);
    if (parsed) {
      settings['typography_line_height'] = { size: parsed.size, unit: parsed.unit };
      hasTypography = true;
      settingsApplied.push('typography_line_height');
    }
  }
  if (styles['letter-spacing']) {
    const parsed = parseValueWithUnit(styles['letter-spacing']);
    if (parsed) {
      settings['typography_letter_spacing'] = { size: parsed.size, unit: parsed.unit };
      hasTypography = true;
      settingsApplied.push('typography_letter_spacing');
    }
  }
  if (styles['text-transform']) {
    settings['typography_text_transform'] = styles['text-transform'];
    hasTypography = true;
    settingsApplied.push('typography_text_transform');
  }
  if (styles['text-decoration']) {
    settings['typography_text_decoration'] = styles['text-decoration'];
    hasTypography = true;
    settingsApplied.push('typography_text_decoration');
  }

  // Enable custom typography flag — without this, Elementor ignores all typography settings
  if (hasTypography) {
    settings['typography_typography'] = 'custom';
  }

  if (styles['text-align']) {
    settings['align'] = styles['text-align'];
    settingsApplied.push('align');
  }

  // Border
  if (styles['border-style']) {
    settings['border_border'] = styles['border-style'];
    settingsApplied.push('border_border');
  }
  if (styles['border-width']) {
    const parsed = parseValueWithUnit(styles['border-width']);
    if (parsed) {
      settings['border_width'] = {
        top: String(parsed.size), right: String(parsed.size),
        bottom: String(parsed.size), left: String(parsed.size),
        unit: parsed.unit, isLinked: true,
      };
      settingsApplied.push('border_width');
    }
  }
  if (styles['border-color']) {
    settings['border_color'] = styles['border-color'];
    settingsApplied.push('border_color');
  }
  if (styles['border-radius']) {
    const parsed = parseValueWithUnit(styles['border-radius']);
    if (parsed) {
      settings['border_radius'] = {
        top: String(parsed.size), right: String(parsed.size),
        bottom: String(parsed.size), left: String(parsed.size),
        unit: parsed.unit, isLinked: true,
      };
      settingsApplied.push('border_radius');
    }
  }

  // Box shadow
  if (styles['box-shadow'] && styles['box-shadow'] !== 'none') {
    settings['box_shadow_box_shadow_type'] = 'yes';
    // Parse: offsetX offsetY blur spread color
    const parts = styles['box-shadow'].match(/(-?\d+(?:\.\d+)?px)/g);
    const colorMatch = styles['box-shadow'].match(/(#[0-9a-fA-F]{3,8}|rgba?\([^)]+\))/);
    if (parts && parts.length >= 2) {
      settings['box_shadow_box_shadow'] = {
        horizontal: parseInt(parts[0]),
        vertical: parseInt(parts[1]),
        blur: parts[2] ? parseInt(parts[2]) : 10,
        spread: parts[3] ? parseInt(parts[3]) : 0,
        color: colorMatch ? colorMatch[1] : 'rgba(0,0,0,0.5)',
      };
    }
    settingsApplied.push('box_shadow');
  }

  // Flex layout (container only)
  if (isContainer) {
    if (styles['display'] === 'flex' || styles['display'] === 'grid') {
      settings['container_type'] = 'flex';
      settings['content_width'] = 'full';
      settingsApplied.push('container_type');
    }
    if (styles['flex-direction']) {
      settings['flex_direction'] = styles['flex-direction'];
      settingsApplied.push('flex_direction');
    }
    if (styles['flex-wrap']) {
      settings['flex_wrap'] = styles['flex-wrap'];
      settingsApplied.push('flex_wrap');
    }
    if (styles['justify-content']) {
      settings['flex_justify_content'] = styles['justify-content'];
      settingsApplied.push('flex_justify_content');
    }
    if (styles['align-items']) {
      settings['flex_align_items'] = styles['align-items'];
      settingsApplied.push('flex_align_items');
    }
    if (styles['gap']) {
      const parsed = parseValueWithUnit(styles['gap']);
      if (parsed) {
        settings['flex_gap'] = { size: parsed.size, unit: parsed.unit, column: '' };
        settingsApplied.push('flex_gap');
      }
    }

    // Width/height for containers
    if (styles['max-width']) {
      const parsed = parseValueWithUnit(styles['max-width']);
      if (parsed) {
        settings['content_width'] = 'boxed';
        settings['boxed_width'] = { size: parsed.size, unit: parsed.unit };
        settingsApplied.push('boxed_width');
      }
    }
    if (styles['min-height']) {
      const parsed = parseValueWithUnit(styles['min-height']);
      if (parsed) {
        settings['min_height'] = { size: parsed.size, unit: parsed.unit };
        settingsApplied.push('min_height');
      }
    }
  }

  // Width for widgets
  if (!isContainer && styles['width']) {
    const parsed = parseValueWithUnit(styles['width']);
    if (parsed) {
      settings['_element_width'] = 'initial';
      settings['_element_custom_width'] = { size: parsed.size, unit: parsed.unit };
      settingsApplied.push('_element_custom_width');
    }
  }

  // Overflow
  if (styles['overflow'] === 'hidden') {
    settings['overflow'] = 'hidden';
    settingsApplied.push('overflow');
  }

  // Advanced
  if (styles['opacity']) {
    settings['_opacity'] = { size: parseFloat(styles['opacity']) * 100 };
    settingsApplied.push('_opacity');
  }
  if (styles['z-index']) {
    settings['_z_index'] = { size: parseInt(styles['z-index'], 10) };
    settingsApplied.push('_z_index');
  }

  // Store applied settings list for trace
  (settings as any).__applied = settingsApplied;

  return settings;
}

// --- Element ID Generation ---

function generateElementId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 7; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return id;
}

// --- HTML Parsing (recursive descent, stack-based) ---

interface ParsedHTMLElement {
  tag: string;
  attributes: Record<string, string>;
  children: ParsedHTMLElement[];
  textContent: string;
  outerHTML: string;
  innerHTML: string;
}

function parseAttributes(attrStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  // Handles: name="value", name='value', name=value, name (boolean), data-* attributes
  const attrRegex = /([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+)))?/g;
  let match;

  while ((match = attrRegex.exec(attrStr)) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }

  return attrs;
}

function parseHTML(html: string): ParsedHTMLElement[] {
  const elements: ParsedHTMLElement[] = [];
  let pos = 0;

  while (pos < html.length) {
    // Skip whitespace/text between tags
    const nextTag = html.indexOf('<', pos);
    if (nextTag === -1) break;

    // Skip comments
    if (html.startsWith('<!--', nextTag)) {
      const commentEnd = html.indexOf('-->', nextTag + 4);
      pos = commentEnd === -1 ? html.length : commentEnd + 3;
      continue;
    }

    // Skip closing tags at this level (shouldn't happen in well-formed HTML at root)
    if (html[nextTag + 1] === '/') {
      const closeEnd = html.indexOf('>', nextTag);
      pos = closeEnd === -1 ? html.length : closeEnd + 1;
      continue;
    }

    // Skip doctype, processing instructions
    if (html[nextTag + 1] === '!' || html[nextTag + 1] === '?') {
      const piEnd = html.indexOf('>', nextTag);
      pos = piEnd === -1 ? html.length : piEnd + 1;
      continue;
    }

    // Parse opening tag
    const tagMatch = html.substring(nextTag).match(/^<(\w[\w-]*)([^>]*?)(\/?)\s*>/);
    if (!tagMatch) {
      pos = nextTag + 1;
      continue;
    }

    const tag = tagMatch[1].toLowerCase();
    const attrStr = tagMatch[2] || '';
    const selfClose = tagMatch[3] === '/' || SELF_CLOSING_TAGS.has(tag);
    const openTagEnd = nextTag + tagMatch[0].length;

    if (selfClose) {
      const outerHTML = tagMatch[0];
      elements.push({
        tag,
        attributes: parseAttributes(attrStr),
        children: [],
        textContent: '',
        outerHTML,
        innerHTML: '',
      });
      pos = openTagEnd;
      continue;
    }

    // Find matching close tag using a stack for nesting
    let depth = 1;
    let searchPos = openTagEnd;
    let closeTagStart = -1;

    while (depth > 0 && searchPos < html.length) {
      const nextOpen = html.indexOf(`<${tag}`, searchPos);
      const nextClose = html.indexOf(`</${tag}`, searchPos);

      if (nextClose === -1) {
        // No closing tag found, treat rest as innerHTML
        searchPos = html.length;
        break;
      }

      // Check if there's a same-tag open before the close
      if (nextOpen !== -1 && nextOpen < nextClose) {
        // Verify it's actually an opening tag (not a different tag like <table when looking for <t)
        const afterTag = html[nextOpen + tag.length + 1];
        if (afterTag && /[\s/>]/.test(afterTag)) {
          depth++;
        }
        searchPos = nextOpen + tag.length + 1;
      } else {
        // Verify closing tag matches exactly
        const afterClose = html[nextClose + tag.length + 2];
        if (afterClose === '>' || (afterClose && /[\s]/.test(afterClose))) {
          depth--;
          if (depth === 0) {
            closeTagStart = nextClose;
          }
        }
        searchPos = nextClose + tag.length + 3;
      }
    }

    if (closeTagStart === -1) {
      // Malformed HTML — treat as self-closing
      elements.push({
        tag,
        attributes: parseAttributes(attrStr),
        children: [],
        textContent: '',
        outerHTML: tagMatch[0],
        innerHTML: '',
      });
      pos = openTagEnd;
      continue;
    }

    const innerHTML = html.substring(openTagEnd, closeTagStart);
    const closeTagEnd = html.indexOf('>', closeTagStart) + 1;
    const outerHTML = html.substring(nextTag, closeTagEnd);

    const children = parseHTML(innerHTML);
    const textContent = innerHTML.replace(/<[^>]*>/g, '').trim();

    elements.push({
      tag,
      attributes: parseAttributes(attrStr),
      children,
      textContent,
      outerHTML,
      innerHTML,
    });

    pos = closeTagEnd;
  }

  return elements;
}

// --- Translation Engine ---

function translateElement(
  element: ParsedHTMLElement,
  availableWidgets: Set<string>,
  report: StitchReport,
  cssRules: CSSRuleMap
): ElementorElement | null {
  const mapping = HTML_TO_WIDGET_MAP[element.tag];
  const styles = resolveStyles(element, cssRules);
  const classes = (element.attributes.class || '').split(/\s+/).filter(Boolean);

  // Container elements
  if (mapping && mapping.widgetType === 'container') {
    const childElements: ElementorElement[] = [];
    for (const child of element.children) {
      const translated = translateElement(child, availableWidgets, report, cssRules);
      if (translated) {
        childElements.push(translated);
      }
    }

    // If container has only text and no children, wrap in text-editor
    if (childElements.length === 0 && element.textContent) {
      childElements.push({
        id: generateElementId(),
        elType: 'widget',
        widgetType: 'text-editor',
        settings: { editor: `<p>${element.textContent}</p>` },
        elements: [],
      });
      report.compatible++;
      report.total_elements++;
      report.trace.push({
        source_tag: '#text',
        source_classes: [],
        action: 'exact',
        target_widget: 'text-editor',
        notes: ['Container text content wrapped in text-editor'],
        settings_applied: ['editor'],
      });
    }

    const containerSettings = mapCssToElementorSettings(styles, true);
    const applied = (containerSettings as any).__applied || [];
    delete (containerSettings as any).__applied;

    report.compatible++;
    report.total_elements++;
    report.trace.push({
      source_tag: element.tag,
      source_classes: classes,
      action: 'container',
      target_widget: 'container',
      settings_applied: applied,
      notes: [`${element.children.length} children, ${childElements.length} translated`],
    });

    return {
      id: generateElementId(),
      elType: 'container',
      isInner: false,
      settings: {
        container_type: 'flex',
        content_width: 'full',
        ...containerSettings,
      },
      elements: childElements,
    };
  }

  // br elements — skip (handled by inline HTML)
  if (element.tag === 'br') return null;

  // Widget elements
  if (!mapping) {
    // Unknown element — try to use as HTML fallback
    if (element.outerHTML.trim()) {
      report.fallback_html++;
      report.total_elements++;
      report.warnings.push({
        element: element.tag,
        action: 'fallback_html',
        reason: `No widget mapping for <${element.tag}>`,
      });
      report.trace.push({
        source_tag: element.tag,
        source_classes: classes,
        action: 'fallback_html',
        target_widget: 'html',
        settings_applied: ['html'],
        notes: [`Unknown element, wrapped in HTML widget`],
      });
      return {
        id: generateElementId(),
        elType: 'widget',
        widgetType: 'html',
        settings: { html: element.outerHTML },
        elements: [],
      };
    }
    return null;
  }

  report.total_elements++;

  // Check if target widget is available
  const widgetAvailable = availableWidgets.has(mapping.widgetType);
  const alternativeAvailable = mapping.alternatives?.find((alt) => availableWidgets.has(alt));

  if (mapping.proRequired && !widgetAvailable) {
    if (!report.pro_required.includes(mapping.widgetType)) {
      report.pro_required.push(mapping.widgetType);
    }

    if (alternativeAvailable) {
      report.approximate++;
      report.warnings.push({
        element: element.tag,
        action: 'approximate',
        reason: `${mapping.widgetType} requires Pro, using ${alternativeAvailable}`,
      });
      report.trace.push({
        source_tag: element.tag, source_classes: classes,
        action: 'approximate', target_widget: alternativeAvailable,
        settings_applied: [], notes: [`Pro required, using alternative`],
      });
      return createWidgetElement(element, alternativeAvailable, styles);
    }

    report.fallback_html++;
    report.warnings.push({
      element: element.tag,
      action: 'fallback_html',
      reason: `${mapping.widgetType} widget requires Pro`,
    });
    report.trace.push({
      source_tag: element.tag, source_classes: classes,
      action: 'fallback_html', target_widget: 'html',
      settings_applied: ['html'], notes: [`Pro required, no alternative`],
    });
    return {
      id: generateElementId(),
      elType: 'widget',
      widgetType: 'html',
      settings: { html: element.outerHTML },
      elements: [],
    };
  }

  if (widgetAvailable && mapping.isExact) {
    report.compatible++;
    const el = createWidgetElement(element, mapping.widgetType, styles);
    const applied = (el.settings as any).__applied;
    delete (el.settings as any).__applied;
    report.trace.push({
      source_tag: element.tag, source_classes: classes,
      action: 'exact', target_widget: mapping.widgetType,
      settings_applied: applied || [], notes: [],
    });
    return el;
  }

  if (widgetAvailable && !mapping.isExact) {
    report.approximate++;
    report.warnings.push({
      element: element.tag,
      action: 'approximate',
      reason: `<${element.tag}> mapped to ${mapping.widgetType} (approximate match)`,
    });
    const el = createWidgetElement(element, mapping.widgetType, styles);
    delete (el.settings as any).__applied;
    report.trace.push({
      source_tag: element.tag, source_classes: classes,
      action: 'approximate', target_widget: mapping.widgetType,
      settings_applied: [], notes: [`Approximate match`],
    });
    return el;
  }

  if (alternativeAvailable) {
    report.approximate++;
    report.warnings.push({
      element: element.tag,
      action: 'approximate',
      reason: `${mapping.widgetType} not available, using ${alternativeAvailable}`,
    });
    const el = createWidgetElement(element, alternativeAvailable, styles);
    delete (el.settings as any).__applied;
    report.trace.push({
      source_tag: element.tag, source_classes: classes,
      action: 'approximate', target_widget: alternativeAvailable,
      settings_applied: [], notes: [`Widget not available, using alternative`],
    });
    return el;
  }

  // HTML fallback
  report.fallback_html++;
  report.warnings.push({
    element: element.tag,
    action: 'fallback_html',
    reason: `${mapping.widgetType} widget not available`,
  });
  report.trace.push({
    source_tag: element.tag, source_classes: classes,
    action: 'fallback_html', target_widget: 'html',
    settings_applied: ['html'], notes: [`Widget not available`],
  });
  return {
    id: generateElementId(),
    elType: 'widget',
    widgetType: 'html',
    settings: { html: element.outerHTML },
    elements: [],
  };
}

function createWidgetElement(
  element: ParsedHTMLElement,
  widgetType: string,
  styles: ParsedStyles
): ElementorElement {
  const cssSettings = mapCssToElementorSettings(styles, false);
  const applied = (cssSettings as any).__applied || [];
  delete (cssSettings as any).__applied;
  let settings: Record<string, unknown> = { ...cssSettings };

  switch (widgetType) {
    case 'heading': {
      settings.title = element.textContent;
      settings.header_size = element.tag;
      if (styles['color']) settings.title_color = styles['color'];
      applied.push('title', 'header_size');
      break;
    }
    case 'text-editor':
      if (element.tag === 'blockquote') {
        settings.editor = `<blockquote>${element.innerHTML || element.textContent}</blockquote>`;
      } else {
        settings.editor = element.innerHTML || `<p>${element.textContent}</p>`;
      }
      applied.push('editor');
      break;
    case 'image': {
      // Handle <figure> containing <img>
      let src = element.attributes.src || '';
      let alt = element.attributes.alt || '';
      if (element.tag === 'figure') {
        const imgChild = element.children.find((c) => c.tag === 'img');
        if (imgChild) {
          src = imgChild.attributes.src || '';
          alt = imgChild.attributes.alt || '';
        }
        const caption = element.children.find((c) => c.tag === 'figcaption');
        if (caption) {
          settings.caption = caption.textContent;
          applied.push('caption');
        }
      }
      settings.image = { url: src, id: '' };
      if (alt) settings.image_alt = alt;
      settings.image_size = 'full';
      applied.push('image', 'image_size');
      break;
    }
    case 'button':
      settings.text = element.textContent || 'Button';
      if (element.attributes.href) {
        settings.link = { url: element.attributes.href, is_external: false };
        applied.push('link');
      }
      applied.push('text');
      break;
    case 'video':
      settings.video_type = 'hosted';
      settings.hosted_url = { url: element.attributes.src || '' };
      applied.push('video_type', 'hosted_url');
      break;
    case 'icon-list': {
      // Proper repeater structure for icon-list widget
      const items: Array<{ text: string; icon: { value: string; library: string } }> = [];
      for (const child of element.children) {
        if (child.tag === 'li') {
          items.push({
            text: child.textContent || '',
            icon: { value: '', library: '' },
          });
        }
      }
      if (items.length > 0) {
        settings.icon_list = items;
        applied.push('icon_list');
      } else {
        // Fallback if no <li> children found
        settings.icon_list = [{ text: element.textContent || '', icon: { value: '', library: '' } }];
        applied.push('icon_list');
      }
      break;
    }
    case 'divider':
      settings.separator_type = 'solid';
      applied.push('separator_type');
      break;
    case 'html':
      settings.html = element.outerHTML;
      applied.push('html');
      break;
    default:
      settings.editor = element.innerHTML || element.textContent;
      applied.push('editor');
  }

  // Stash applied list for trace
  (settings as any).__applied = applied;

  return {
    id: generateElementId(),
    elType: 'widget',
    widgetType,
    settings,
    elements: [],
  };
}

// --- Public API ---

export async function handleStitchTranslate(
  config: AppConfig,
  site: string,
  html: string,
  css?: string
): Promise<StitchResult> {
  const siteKey = resolveSiteKey(config, site);
  const capabilities = await handleSitesCapabilities(config, siteKey);
  const availableWidgets = new Set(capabilities.available_widgets);
  const cssRules = parseCSSString(css || '');

  const report: StitchReport = {
    total_elements: 0,
    compatible: 0,
    approximate: 0,
    fallback_html: 0,
    skipped: 0,
    pro_required: [],
    warnings: [],
    trace: [],
  };

  const parsedElements = parseHTML(html);
  const elementorData: ElementorElement[] = [];

  // Wrap all top-level elements in a container if they aren't already containers
  const topLevelContainer: ElementorElement = {
    id: generateElementId(),
    elType: 'container',
    isInner: false,
    settings: {
      container_type: 'flex',
      content_width: 'full',
      flex_direction: 'column',
    },
    elements: [],
  };

  for (const element of parsedElements) {
    const translated = translateElement(element, availableWidgets, report, cssRules);
    if (translated) {
      if (translated.elType === 'container') {
        elementorData.push(translated);
      } else {
        topLevelContainer.elements.push(translated);
      }
    }
  }

  // If we accumulated non-container widgets, add the wrapper container
  if (topLevelContainer.elements.length > 0) {
    elementorData.unshift(topLevelContainer);
  }

  return { elementor_data: elementorData, report };
}

export async function handleStitchPreflight(
  config: AppConfig,
  site: string,
  html: string
): Promise<StitchReport> {
  const result = await handleStitchTranslate(config, site, html);
  return result.report;
}

export async function handleStitchInject(
  config: AppConfig,
  site: string,
  elementorData: ElementorElement[],
  title: string,
  status?: string
): Promise<{ page_id: number; url: string }> {
  return handlePagesCreate(config, site, title, elementorData, status ?? 'draft');
}
