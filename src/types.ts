import { z } from 'zod';

// --- Config Schemas ---

export const SiteConfigSchema = z.object({
  url: z.string().url().refine((url) => url.startsWith('https://'), {
    message: 'Only HTTPS URLs are allowed',
  }),
  username: z.string().min(1),
  appPassword: z.string().min(1),
});

export const SettingsSchema = z.object({
  timeout: z.number().positive().default(30000),
  max_retries: z.number().int().min(0).default(3),
  backup_before_write: z.boolean().default(true),
});

export const AppConfigSchema = z.object({
  sites: z.record(z.string(), SiteConfigSchema),
  settings: SettingsSchema,
});

export type SiteConfig = z.infer<typeof SiteConfigSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type AppConfig = z.infer<typeof AppConfigSchema>;

// --- WP/Elementor Types ---

export interface SiteStatus {
  key: string;
  url: string;
  status: 'online' | 'offline';
}

export interface SiteCapabilities {
  wp_version: string;
  php_version: string;
  elementor_version: string;
  pro_variant: 'pro' | 'pro-elements' | 'free' | null;
  pro_version: string | null;
  theme: string;
  active_plugins: string[];
  available_widgets: string[];
  post_types: string[];
}

export interface PageSummary {
  id: number;
  title: string;
  slug: string;
  status: string;
  modified: string;
  elementor: boolean;
}

export interface PageDetail {
  id: number;
  title: string;
  slug: string;
  status: string;
  modified: string;
  elementor: boolean;
  elementor_data: ElementorElement[] | null;
}

export interface ElementorElement {
  id: string;
  elType: 'container' | 'widget' | 'section' | 'column';
  widgetType?: string;
  isInner?: boolean;
  settings: Record<string, unknown>;
  elements: ElementorElement[];
}

export interface BackupResult {
  backup_id: string;
  page_id: number;
  timestamp: string;
}

// --- WP REST API Types ---

export interface WPPage {
  id: number;
  title: { rendered: string };
  slug: string;
  status: string;
  modified: string;
  meta?: Record<string, unknown>;
}

export interface WPError {
  code: string;
  message: string;
  data?: { status: number };
}
