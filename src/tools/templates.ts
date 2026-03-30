import { resolveSiteKey, createClient } from './sites.js';
import type { AppConfig, ElementorElement } from '../types.js';

export interface TemplateSummary {
  id: number;
  title: string;
  type: string;
  modified: string;
}

export interface TemplateDetail extends TemplateSummary {
  elementor_data: ElementorElement[] | null;
}

export async function handleTemplatesList(
  config: AppConfig,
  site: string,
  type?: string
): Promise<TemplateSummary[]> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const params: Record<string, unknown> = {};
  if (type && type !== 'all') {
    params.type = type;
  }

  return client.get<TemplateSummary[]>(
    '/wp-json/mcp-bridge/v1/elementor/templates',
    params
  );
}

export async function handleTemplatesGet(
  config: AppConfig,
  site: string,
  templateId: number
): Promise<TemplateDetail> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  return client.get<TemplateDetail>(
    `/wp-json/mcp-bridge/v1/elementor/templates/${templateId}`
  );
}

export async function handleTemplatesImport(
  config: AppConfig,
  site: string,
  templateJson: ElementorElement[],
  title: string,
  type?: string
): Promise<{ template_id: number }> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  return client.post<{ template_id: number }>(
    '/wp-json/mcp-bridge/v1/elementor/templates',
    {
      title,
      type: type ?? 'page',
      elementor_data: templateJson,
    }
  );
}

export async function handleTemplatesClone(
  config: AppConfig,
  sourceSite: string,
  templateId: number,
  targetSite: string,
  newTitle?: string
): Promise<{ template_id: number }> {
  // Get template from source
  const template = await handleTemplatesGet(config, sourceSite, templateId);

  if (!template.elementor_data) {
    throw new Error(`Template ${templateId} has no Elementor data to clone.`);
  }

  // Import to target
  return handleTemplatesImport(
    config,
    targetSite,
    template.elementor_data,
    newTitle ?? template.title,
    template.type
  );
}
