import * as fs from 'node:fs';
import * as path from 'node:path';
import yaml from 'js-yaml';
import dotenv from 'dotenv';
import { AppConfigSchema, type AppConfig } from './types.js';

interface RawYamlConfig {
  sites?: Record<string, { url?: string; username?: string }>;
  settings?: Record<string, unknown>;
}

export function loadConfig(basePath?: string): AppConfig {
  const dir = basePath ?? process.cwd();
  const yamlPath = path.join(dir, 'config.yaml');
  const envPath = path.join(dir, '.env');

  // Load .env file if it exists (populates process.env)
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }

  // Load config.yaml
  if (!fs.existsSync(yamlPath)) {
    throw new Error(`Config file not found: ${yamlPath}`);
  }

  const rawYaml = yaml.load(
    fs.readFileSync(yamlPath, 'utf-8')
  ) as RawYamlConfig;

  if (!rawYaml?.sites || typeof rawYaml.sites !== 'object') {
    throw new Error('config.yaml must contain a "sites" object');
  }

  // Merge credentials from env vars
  const sites: Record<string, { url: string; username: string; appPassword: string }> = {};

  for (const [key, site] of Object.entries(rawYaml.sites)) {
    const envKey = `SITE_${key.toUpperCase()}_APP_PASSWORD`;
    const appPassword = process.env[envKey];

    if (!appPassword) {
      throw new Error(
        `Missing credential for site "${key}". Set ${envKey} in .env or environment.`
      );
    }

    sites[key] = {
      url: site.url ?? '',
      username: site.username ?? '',
      appPassword,
    };
  }

  // Validate with zod
  const config = AppConfigSchema.parse({
    sites,
    settings: rawYaml.settings ?? {},
  });

  return config;
}
