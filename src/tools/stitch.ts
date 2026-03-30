import { resolveSiteKey, createClient } from './sites.js';
import { handleSitesCapabilities } from './sites.js';
import { handlePagesCreate } from './pages.js';
import type { AppConfig, ElementorElement, SiteCapabilities } from '../types.js';

// --- Types ---

export interface StitchReport {
  total_elements: number;
  compatible: number;
  approximate: number;
  fallback_html: number;
  skipped: number;
  pro_required: string[];
  warnings: StitchWarning[];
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
  h1: { widgetType: 'heading', isExact: true, proRequired: false },
  h2: { widgetType: 'heading', isExact: true, proRequired: false },
  h3: { widgetType: 'heading', isExact: true, proRequired: false },
  h4: { widgetType: 'heading', isExact: true, proRequired: false },
  h5: { widgetType: 'heading', isExact: true, proRequired: false },
  h6: { widgetType: 'heading', isExact: true, proRequired: false },
  p: { widgetType: 'text-editor', isExact: true, proRequired: false },
  img: { widgetType: 'image', isExact: true, proRequired: false },
  button: { widgetType: 'button', isExact: true, proRequired: false },
  a: { widgetType: 'button', isExact: false, proRequired: false, alternatives: ['text-editor'] },
  ul: { widgetType: 'icon-list', isExact: false, proRequired: false, alternatives: ['text-editor'] },
  ol: { widgetType: 'icon-list', isExact: false, proRequired: false, alternatives: ['text-editor'] },
  video: { widgetType: 'video', isExact: true, proRequired: false },
  iframe: { widgetType: 'html', isExact: true, proRequired: false },
  form: { widgetType: 'form', isExact: true, proRequired: true },
  nav: { widgetType: 'nav-menu', isExact: true, proRequired: true },
  table: { widgetType: 'html', isExact: false, proRequired: false },
  svg: { widgetType: 'html', isExact: false, proRequired: false },
  canvas: { widgetType: 'html', isExact: false, proRequired: false },
  div: { widgetType: 'container', isExact: true, proRequired: false },
  section: { widgetType: 'container', isExact: true, proRequired: false },
  header: { widgetType: 'container', isExact: true, proRequired: false },
  footer: { widgetType: 'container', isExact: true, proRequired: false },
  main: { widgetType: 'container', isExact: true, proRequired: false },
  article: { widgetType: 'container', isExact: true, proRequired: false },
  aside: { widgetType: 'container', isExact: true, proRequired: false },
};

// --- CSS Parsing ---

interface ParsedStyles {
  [property: string]: string;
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
      }
    }
    // Individual sides
    for (const side of ['top', 'right', 'bottom', 'left']) {
      const key = `${prop}-${side}`;
      if (styles[key]) {
        const parsed = parseValueWithUnit(styles[key]);
        if (parsed) {
          if (!settings[prop]) {
            settings[prop] = { top: '0', right: '0', bottom: '0', left: '0', unit: parsed.unit, isLinked: false };
          }
          (settings[prop] as Record<string, string>)[side] = String(parsed.size);
        }
      }
    }
  }

  // Colors
  if (styles['background-color']) {
    settings['background_color'] = styles['background-color'];
  }
  if (styles['color']) {
    settings['color'] = styles['color'];
  }

  // Typography
  if (styles['font-size']) {
    const parsed = parseValueWithUnit(styles['font-size']);
    if (parsed) {
      settings['typography_font_size'] = { size: parsed.size, unit: parsed.unit };
    }
  }
  if (styles['font-family']) {
    settings['typography_font_family'] = styles['font-family'].replace(/['"]/g, '');
  }
  if (styles['font-weight']) {
    settings['typography_font_weight'] = styles['font-weight'];
  }
  if (styles['line-height']) {
    const parsed = parseValueWithUnit(styles['line-height']);
    if (parsed) {
      settings['typography_line_height'] = { size: parsed.size, unit: parsed.unit };
    }
  }
  if (styles['text-align']) {
    settings['align'] = styles['text-align'];
  }

  // Border
  if (styles['border-radius']) {
    const parsed = parseValueWithUnit(styles['border-radius']);
    if (parsed) {
      settings['border_radius'] = {
        top: String(parsed.size),
        right: String(parsed.size),
        bottom: String(parsed.size),
        left: String(parsed.size),
        unit: parsed.unit,
        isLinked: true,
      };
    }
  }

  // Flex layout (container only)
  if (isContainer) {
    if (styles['display'] === 'flex' || styles['display'] === 'grid') {
      settings['content_width'] = 'full';
    }
    if (styles['flex-direction']) {
      settings['flex_direction'] = styles['flex-direction'];
    }
    if (styles['justify-content']) {
      settings['flex_justify_content'] = styles['justify-content'];
    }
    if (styles['align-items']) {
      settings['flex_align_items'] = styles['align-items'];
    }
    if (styles['gap']) {
      const parsed = parseValueWithUnit(styles['gap']);
      if (parsed) {
        settings['flex_gap'] = { size: parsed.size, unit: parsed.unit, column: '' };
      }
    }
  }

  // Advanced
  if (styles['opacity']) {
    settings['_opacity'] = { size: parseFloat(styles['opacity']) * 100 };
  }
  if (styles['z-index']) {
    settings['_z_index'] = { size: parseInt(styles['z-index'], 10) };
  }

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

// --- HTML Parsing (lightweight regex-based) ---

interface ParsedHTMLElement {
  tag: string;
  attributes: Record<string, string>;
  children: ParsedHTMLElement[];
  textContent: string;
  outerHTML: string;
  innerHTML: string;
}

function parseHTML(html: string): ParsedHTMLElement[] {
  const elements: ParsedHTMLElement[] = [];
  const selfClosingTags = new Set(['img', 'br', 'hr', 'input', 'meta', 'link']);

  // Simple regex-based parser for top-level elements
  const tagRegex = /<(\w+)([^>]*)(?:\/>|>([\s\S]*?)<\/\1>)/gi;
  let match;

  while ((match = tagRegex.exec(html)) !== null) {
    const tag = match[1].toLowerCase();
    const attrStr = match[2] || '';
    const innerHTML = match[3] || '';
    const outerHTML = match[0];

    const attributes = parseAttributes(attrStr);

    const children = selfClosingTags.has(tag) ? [] : parseHTML(innerHTML);

    // Extract text content (strip inner tags)
    const textContent = innerHTML.replace(/<[^>]*>/g, '').trim();

    elements.push({ tag, attributes, children, textContent, outerHTML, innerHTML });
  }

  return elements;
}

function parseAttributes(attrStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /(\w[\w-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+)))?/g;
  let match;

  while ((match = attrRegex.exec(attrStr)) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }

  return attrs;
}

// --- Translation Engine ---

function translateElement(
  element: ParsedHTMLElement,
  availableWidgets: Set<string>,
  report: StitchReport,
  cssRules?: string
): ElementorElement | null {
  const mapping = HTML_TO_WIDGET_MAP[element.tag];
  const styles = parseInlineStyles(element.attributes.style || '');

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
    }

    const containerSettings = mapCssToElementorSettings(styles, true);
    report.compatible++;
    report.total_elements++;

    return {
      id: generateElementId(),
      elType: 'container',
      isInner: false,
      settings: {
        content_width: 'full',
        ...containerSettings,
      },
      elements: childElements,
    };
  }

  // Widget elements
  if (!mapping) {
    // Unknown element -- try to use as HTML fallback
    if (element.outerHTML.trim()) {
      report.fallback_html++;
      report.total_elements++;
      report.warnings.push({
        element: element.tag,
        action: 'fallback_html',
        reason: `No widget mapping for <${element.tag}>`,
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
    // Pro widget not available -- check alternatives
    if (alternativeAvailable) {
      report.approximate++;
      report.warnings.push({
        element: element.tag,
        action: 'approximate',
        reason: `${mapping.widgetType} requires Pro, using ${alternativeAvailable}`,
      });
      if (!report.pro_required.includes(mapping.widgetType)) {
        report.pro_required.push(mapping.widgetType);
      }
      return createWidgetElement(element, alternativeAvailable, styles);
    }

    // Fallback to HTML
    report.fallback_html++;
    report.warnings.push({
      element: element.tag,
      action: 'fallback_html',
      reason: `${mapping.widgetType} widget requires Pro`,
    });
    if (!report.pro_required.includes(mapping.widgetType)) {
      report.pro_required.push(mapping.widgetType);
    }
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
    return createWidgetElement(element, mapping.widgetType, styles);
  }

  if (widgetAvailable && !mapping.isExact) {
    report.approximate++;
    report.warnings.push({
      element: element.tag,
      action: 'approximate',
      reason: `<${element.tag}> mapped to ${mapping.widgetType} (approximate match)`,
    });
    return createWidgetElement(element, mapping.widgetType, styles);
  }

  if (alternativeAvailable) {
    report.approximate++;
    report.warnings.push({
      element: element.tag,
      action: 'approximate',
      reason: `${mapping.widgetType} not available, using ${alternativeAvailable}`,
    });
    return createWidgetElement(element, alternativeAvailable, styles);
  }

  // HTML fallback
  report.fallback_html++;
  report.warnings.push({
    element: element.tag,
    action: 'fallback_html',
    reason: `${mapping.widgetType} widget not available`,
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
  let settings: Record<string, unknown> = { ...cssSettings };

  switch (widgetType) {
    case 'heading': {
      const level = element.tag.match(/^h(\d)$/)?.[1] ?? '2';
      settings.title = element.textContent;
      settings.header_size = element.tag;
      if (styles['color']) settings.title_color = styles['color'];
      break;
    }
    case 'text-editor':
      settings.editor = element.innerHTML || `<p>${element.textContent}</p>`;
      break;
    case 'image':
      settings.image = {
        url: element.attributes.src || '',
        id: '',
      };
      if (element.attributes.alt) {
        settings.image_alt = element.attributes.alt;
      }
      settings.image_size = 'full';
      break;
    case 'button':
      settings.text = element.textContent || 'Button';
      if (element.attributes.href) {
        settings.link = { url: element.attributes.href, is_external: false };
      }
      break;
    case 'video':
      settings.video_type = 'hosted';
      settings.hosted_url = { url: element.attributes.src || '' };
      break;
    case 'icon-list':
      settings.editor = element.innerHTML;
      break;
    case 'html':
      settings.html = element.outerHTML;
      break;
    default:
      settings.editor = element.innerHTML || element.textContent;
  }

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
  _css?: string
): Promise<StitchResult> {
  const siteKey = resolveSiteKey(config, site);
  const capabilities = await handleSitesCapabilities(config, siteKey);
  const availableWidgets = new Set(capabilities.available_widgets);

  const report: StitchReport = {
    total_elements: 0,
    compatible: 0,
    approximate: 0,
    fallback_html: 0,
    skipped: 0,
    pro_required: [],
    warnings: [],
  };

  const parsedElements = parseHTML(html);
  const elementorData: ElementorElement[] = [];

  // Wrap all top-level elements in a container if they aren't already containers
  const topLevelContainer: ElementorElement = {
    id: generateElementId(),
    elType: 'container',
    isInner: false,
    settings: {
      content_width: 'full',
      flex_direction: 'column',
    },
    elements: [],
  };

  for (const element of parsedElements) {
    const translated = translateElement(element, availableWidgets, report, _css);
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
