import { resolveSiteKey, createClient } from './sites.js';
import type { AppConfig } from '../types.js';

export interface ElementorSettings {
  global_colors: Array<{
    id: string;
    title: string;
    color: string;
  }>;
  global_fonts: Array<{
    id: string;
    title: string;
    font_family: string;
    font_weight: string;
  }>;
  theme_settings: Record<string, unknown>;
  container_defaults: Record<string, unknown>;
}

export async function handleSettingsGet(
  config: AppConfig,
  site: string
): Promise<ElementorSettings> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  return client.get<ElementorSettings>('/wp-json/mcp-bridge/v1/elementor/settings');
}

export async function handleSettingsUpdate(
  config: AppConfig,
  site: string,
  settings: Record<string, unknown>
): Promise<{ success: boolean; backup_id: string | null }> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  return client.post<{ success: boolean; backup_id: string | null }>(
    '/wp-json/mcp-bridge/v1/elementor/settings',
    {
      settings,
      backup: config.settings.backup_before_write,
    }
  );
}
