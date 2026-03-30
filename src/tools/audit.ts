import { resolveSiteKey, createClient } from './sites.js';
import type { AppConfig } from '../types.js';

export interface AuditReport {
  checks_run: string[];
  results: Record<string, unknown>;
  summary: {
    total_issues: number;
    critical: number;
    warnings: number;
  };
}

const AVAILABLE_CHECKS = [
  'broken_widgets',
  'missing_media',
  'unused_media',
  'schema_markup',
  'widget_inventory',
  'custom_css_report',
  'global_colors_usage',
] as const;

export type AuditCheck = typeof AVAILABLE_CHECKS[number];

export async function handleAuditRun(
  config: AppConfig,
  site: string,
  checks?: string[]
): Promise<AuditReport> {
  const siteKey = resolveSiteKey(config, site);
  const client = createClient(config, siteKey);

  const params: Record<string, unknown> = {};
  if (checks && checks.length > 0) {
    // Validate check names
    for (const check of checks) {
      if (!AVAILABLE_CHECKS.includes(check as AuditCheck)) {
        throw new Error(
          `Unknown audit check: "${check}". Available: ${AVAILABLE_CHECKS.join(', ')}`
        );
      }
    }
    params['checks[]'] = checks.join(',');
  }

  return client.get<AuditReport>('/wp-json/mcp-bridge/v1/audit', params);
}

export function getAvailableChecks(): string[] {
  return [...AVAILABLE_CHECKS];
}
