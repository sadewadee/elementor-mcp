import { resolveSiteKey, createClient } from './sites.js';
import type {
  AppConfig,
  PageSummary,
  PageDetail,
  ElementorElement,
  WPPage,
} from '../types.js';

export async function handlePagesList(
  config: AppConfig,
  site: string,
  status?: string
): Promise<PageSummary[]> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const params: Record<string, unknown> = {
    per_page: 100,
    _fields: 'id,title,slug,status,modified,meta',
  };
  if (status && status !== 'all') {
    params.status = status;
  }

  const pages = await client.get<WPPage[]>('/wp-json/wp/v2/pages', params);

  return pages.map((page) => ({
    id: page.id,
    title: page.title.rendered,
    slug: page.slug,
    status: page.status,
    modified: page.modified,
    elementor: Boolean(page.meta?.['_elementor_edit_mode']),
  }));
}

export async function handlePagesGet(
  config: AppConfig,
  site: string,
  pageId: number
): Promise<PageDetail> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const [page, elemResponse] = await Promise.all([
    client.get<WPPage>(`/wp-json/wp/v2/pages/${pageId}`),
    client.get<{ elementor_data: ElementorElement[] | null }>(
      `/wp-json/mcp-bridge/v1/elementor/page/${pageId}`
    ),
  ]);

  const elementorData = elemResponse.elementor_data;

  return {
    id: page.id,
    title: page.title.rendered,
    slug: page.slug,
    status: page.status,
    modified: page.modified,
    elementor: elementorData !== null && elementorData.length > 0,
    elementor_data: elementorData,
  };
}

export async function handlePagesUpdate(
  config: AppConfig,
  site: string,
  pageId: number,
  elementorData: ElementorElement[]
): Promise<{ success: boolean; backup_id: string | null }> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const result = await client.post<{ success: boolean; backup_id: string | null }>(
    `/wp-json/mcp-bridge/v1/elementor/page/${pageId}`,
    {
      elementor_data: elementorData,
      backup: config.settings.backup_before_write,
    }
  );

  return result;
}

export async function handlePagesCreate(
  config: AppConfig,
  site: string,
  title: string,
  elementorData?: ElementorElement[],
  status?: string
): Promise<{ page_id: number; url: string }> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  // Create the WordPress page
  const page = await client.post<{ id: number; link: string }>('/wp-json/wp/v2/pages', {
    title,
    status: status ?? 'draft',
  });

  // If Elementor data provided, inject it via bridge
  if (elementorData && elementorData.length > 0) {
    await client.post(`/wp-json/mcp-bridge/v1/elementor/page/${page.id}`, {
      elementor_data: elementorData,
      backup: false, // New page, nothing to backup
    });
  }

  return {
    page_id: page.id,
    url: page.link,
  };
}
