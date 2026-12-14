import { invoke } from '@tauri-apps/api/core';
import { isRecord, managementApi, readBoolean, readString } from './managementApi';
import type { CoreHealthModel } from './coreHealthCheck';
import type { ModelOption } from './modelService';

export type GlobalModelMapping = {
  name: string;
  target: string;
  enabled: boolean;
  displayName?: string;
};

export type ModelMappingGroup = {
  names: string[];
  target: string;
  enabled: boolean;
};

export type ModelMappingValidationError =
  | { code: 'empty-name'; index: number }
  | { code: 'invalid-name'; index: number; name: string }
  | { code: 'empty-target'; index: number; name: string }
  | { code: 'self-mapping'; index: number; name: string }
  | { code: 'duplicate-name'; index: number; name: string }
  | { code: 'cycle'; index: number; name: string };

const MANAGEMENT_PATH = '/config/routing/model-mappings';

function isNotFoundError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('(404)') && message.toLowerCase().includes('not_found');
}

function parseMappingItem(raw: unknown): GlobalModelMapping | null {
  if (!isRecord(raw)) return null;
  const name = readString(raw, 'name');
  const target = readString(raw, 'target');
  if (!name || !target) return null;
  const enabled = typeof raw.enabled === 'boolean' ? readBoolean(raw, 'enabled') : true;
  const displayName = readString(raw, 'display-name', 'displayName') || undefined;
  return { name, target, enabled, ...(displayName ? { displayName } : {}) };
}

export async function readGlobalModelMappings(): Promise<GlobalModelMapping[]> {
  try {
    const raw = await managementApi.get<unknown>(MANAGEMENT_PATH);
    if (!Array.isArray(raw)) return [];
    return raw.map(parseMappingItem).filter((item): item is GlobalModelMapping => item !== null);
  } catch (error) {
    if (isNotFoundError(error)) return [];
    throw error;
  }
}

export async function saveGlobalModelMappings(mappings: GlobalModelMapping[]): Promise<GlobalModelMapping[]> {
  const normalized = normalizeMappingsForSave(mappings);
  if (normalized.length === 0) {
    try {
      await managementApi.delete(MANAGEMENT_PATH);
    } catch (error) {
      if (!isNotFoundError(error)) {
        await managementApi.put(MANAGEMENT_PATH, []);
      }
    }
    return [];
  }

  const payload = normalized.map((entry) => ({
    name: entry.name,
    target: entry.target,
    ...(entry.enabled ? {} : { enabled: false }),
    ...(entry.displayName ? { 'display-name': entry.displayName } : {}),
  }));
  await managementApi.put(MANAGEMENT_PATH, payload);
  return normalized;
}

export async function readAvailableTargetModels(): Promise<ModelOption[]> {
  const raw = await invoke<CoreHealthModel[]>('get_core_models');
  return raw
    .map((item) => ({
      name: item.name.trim(),
      alias: item.displayName?.trim() || undefined,
    }))
    .filter((item) => item.name.length > 0);
}

export function splitLogicalNameTokens(input: string): string[] {
  return input
    .split(/[\s,，;；\r\n]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

export function groupModelMappings(mappings: GlobalModelMapping[]): ModelMappingGroup[] {
  const groups: ModelMappingGroup[] = [];
  const indexByKey = new Map<string, number>();

  for (const item of normalizeMappingsForSave(mappings)) {
    const key = `${item.target.toLowerCase()}::${item.enabled ? '1' : '0'}`;
    const existingIndex = indexByKey.get(key);
    if (existingIndex !== undefined) {
      groups[existingIndex].names.push(item.name);
    } else {
      indexByKey.set(key, groups.length);
      groups.push({
        names: [item.name],
        target: item.target,
        enabled: item.enabled,
      });
    }
  }
  return groups;
}

export function flattenModelMappingGroups(groups: ModelMappingGroup[]): GlobalModelMapping[] {
  const result: GlobalModelMapping[] = [];
  for (const group of groups) {
    const names = group.names.map((name) => name.trim()).filter(Boolean);
    const target = group.target.trim();
    if (names.length === 0 && !target) continue;
    if (names.length === 0) {
      result.push({ name: '', target, enabled: group.enabled });
      continue;
    }
    for (const name of names) {
      result.push({ name, target, enabled: group.enabled });
    }
  }
  return result;
}

export function normalizeMappingsForSave(mappings: GlobalModelMapping[]): GlobalModelMapping[] {
  return mappings
    .map((entry) => ({
      name: entry.name.trim(),
      target: entry.target.trim(),
      enabled: entry.enabled,
      ...(entry.displayName?.trim() ? { displayName: entry.displayName.trim() } : {}),
    }))
    .filter((entry) => entry.name.length > 0 || entry.target.length > 0);
}

export function validateModelMappings(mappings: GlobalModelMapping[]): ModelMappingValidationError | null {
  const normalized = normalizeMappingsForSave(mappings);
  const seen = new Set<string>();
  const activeEdges = new Map<string, { targetKey: string; index: number; name: string }>();

  for (let index = 0; index < normalized.length; index += 1) {
    const entry = normalized[index];
    if (!entry.name) return { code: 'empty-name', index };
    if (/\s/.test(entry.name) || entry.name.length > 240) {
      return { code: 'invalid-name', index, name: entry.name };
    }
    if (!entry.target) return { code: 'empty-target', index, name: entry.name };
    const nameKey = entry.name.toLowerCase();
    const targetKey = entry.target.toLowerCase();
    if (nameKey === targetKey) {
      return { code: 'self-mapping', index, name: entry.name };
    }
    if (seen.has(nameKey)) {
      return { code: 'duplicate-name', index, name: entry.name };
    }
    seen.add(nameKey);
    if (entry.enabled) {
      activeEdges.set(nameKey, { targetKey, index, name: entry.name });
    }
  }

  for (const [startKey, meta] of activeEdges.entries()) {
    const visited = new Set<string>([startKey]);
    let current = meta.targetKey;
    while (activeEdges.has(current)) {
      if (visited.has(current)) {
        return { code: 'cycle', index: meta.index, name: meta.name };
      }
      visited.add(current);
      current = activeEdges.get(current)!.targetKey;
    }
  }

  return null;
}

export function areMappingsEqual(left: GlobalModelMapping[], right: GlobalModelMapping[]): boolean {
  const a = normalizeMappingsForSave(left);
  const b = normalizeMappingsForSave(right);
  if (a.length !== b.length) return false;
  return a.every((item, index) => (
    item.name === b[index].name
      && item.target === b[index].target
      && item.enabled === b[index].enabled
      && (item.displayName ?? '') === (b[index].displayName ?? '')
  ));
}
