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

export async function handlePagesClone(
  config: AppConfig,
  sourceSite: string,
  sourcePageId: number,
  targetSite: string,
  newTitle?: string
): Promise<{ new_page_id: number; url: string; media_transferred: number }> {
  // Get page from source
  const sourcePage = await handlePagesGet(config, sourceSite, sourcePageId);

  if (!sourcePage.elementor_data) {
    throw new Error(`Page ${sourcePageId} has no Elementor data to clone.`);
  }

  // Create page on target
  const result = await handlePagesCreate(
    config,
    targetSite,
    newTitle ?? sourcePage.title,
    sourcePage.elementor_data,
    sourcePage.status
  );

  return {
    new_page_id: result.page_id,
    url: result.url,
    media_transferred: 0, // TODO: media transfer in future iteration
  };
}

export async function handleBackupList(
  config: AppConfig,
  site: string,
  pageId: number
): Promise<Array<{ backup_id: string; page_id: number; timestamp: string }>> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  return client.get<Array<{ backup_id: string; page_id: number; timestamp: string }>>(
    `/wp-json/mcp-bridge/v1/backup/list/${pageId}`
  );
}

export async function handleBackupRestore(
  config: AppConfig,
  site: string,
  backupId: string
): Promise<{ success: boolean; restored: string; page_id: number }> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  return client.post<{ success: boolean; restored: string; page_id: number }>(
    `/wp-json/mcp-bridge/v1/backup/restore/${backupId}`,
    {}
  );
}
