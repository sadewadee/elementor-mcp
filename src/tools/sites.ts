import { WPClient } from '../wp-client.js';
import type { AppConfig, SiteStatus, SiteCapabilities } from '../types.js';

export function resolveSiteKey(config: AppConfig, site?: string): string {
  const keys = Object.keys(config.sites);
  if (!site || site === '') {
    if (keys.length === 1) return keys[0];
    throw new Error('Multiple sites configured. Please specify a site key.');
  }
  if (!config.sites[site]) {
    throw new Error(`Site "${site}" not found in config. Available: ${keys.join(', ')}`);
  }
  return site;
}

export function createClient(config: AppConfig, siteKey: string): WPClient {
  const site = config.sites[siteKey];
  return new WPClient({
    url: site.url,
    username: site.username,
    appPassword: site.appPassword,
    timeout: config.settings.timeout,
    maxRetries: config.settings.max_retries,
  });
}

export async function handleSitesList(config: AppConfig): Promise<SiteStatus[]> {
  const results: SiteStatus[] = [];

  const entries = Object.entries(config.sites);
  const pings = await Promise.allSettled(
    entries.map(async ([key, site]) => {
      const client = new WPClient({
        url: site.url,
        username: site.username,
        appPassword: site.appPassword,
        timeout: config.settings.timeout,
      });
      const online = await client.ping();
      return { key, url: site.url, status: online ? 'online' : 'offline' } as SiteStatus;
    })
  );

  for (const result of pings) {
    if (result.status === 'fulfilled') {
      results.push(result.value);
    }
  }

  return results;
}

export async function handleSitesCapabilities(
  config: AppConfig,
  site: string
): Promise<SiteCapabilities> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);
  return client.get<SiteCapabilities>('/wp-json/mcp-bridge/v1/capabilities');
}
