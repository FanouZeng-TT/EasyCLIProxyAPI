import { invoke } from '@tauri-apps/api/core';
import { isRecord, managementApi, readBoolean, readString } from './managementApi';
import type { CoreHealthModel } from './coreHealthCheck';
import type { ModelOption } from './modelService';

export type ModelMappingThinking =
  | ''
  | 'none'
  | 'auto'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

export const MODEL_MAPPING_THINKING_OPTIONS: readonly ModelMappingThinking[] = [
  '',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const;

export type TargetModelThinkingSupport = {
  levels?: string[];
  min?: number;
  max?: number;
  zeroAllowed?: boolean;
  dynamicAllowed?: boolean;
};

export type TargetModelOption = ModelOption & {
  thinking?: TargetModelThinkingSupport;
};

export type GlobalModelMapping = {
  name: string;
  target: string;
  enabled: boolean;
  displayName?: string;
  thinking?: ModelMappingThinking;
};

export type GlobalModelMappingConfig = {
  exposeOnlyMappedModels: boolean;
  mappings: GlobalModelMapping[];
};

export type ModelMappingValidationError =
  | { code: 'empty-name'; index: number }
  | { code: 'invalid-name'; index: number; name: string }
  | { code: 'empty-target'; index: number; name: string }
  | { code: 'self-mapping'; index: number; name: string }
  | { code: 'duplicate-name'; index: number; name: string }
  | { code: 'cycle'; index: number; name: string }
  | { code: 'expose-only-empty' };

const MAPPINGS_PATH = '/config/routing/model-mappings';
const EXPOSE_ONLY_PATH = '/config/routing/expose-only-mapped-models';
const AVAILABLE_MODELS_PATH = '/routing/available-models';

const VALID_THINKING_LEVELS = new Set<string>([
  'none',
  'auto',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

function isNotFoundError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('(404)');
}

export function normalizeMappingThinking(raw: unknown): ModelMappingThinking {
  if (typeof raw !== 'string') return '';
  const normalized = raw.trim().toLowerCase();
  if (!normalized || normalized === 'inherit') return '';
  return VALID_THINKING_LEVELS.has(normalized) ? (normalized as ModelMappingThinking) : '';
}

function parseMappingItem(raw: unknown): GlobalModelMapping | null {
  if (!isRecord(raw)) return null;
  const name = readString(raw, 'name');
  const target = readString(raw, 'target');
  if (!name || !target) return null;
  const enabled = typeof raw.enabled === 'boolean' ? readBoolean(raw, 'enabled') : true;
  const displayName = readString(raw, 'display-name', 'displayName') || undefined;
  const thinking = normalizeMappingThinking(raw.thinking);
  return {
    name,
    target,
    enabled,
    ...(displayName ? { displayName } : {}),
    ...(thinking ? { thinking } : {}),
  };
}

function parseThinkingSupport(raw: unknown): TargetModelThinkingSupport | undefined {
  if (!isRecord(raw)) return undefined;
  const levels = Array.isArray(raw.levels)
    ? raw.levels
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
    : undefined;
  const min = typeof raw.min === 'number' && Number.isFinite(raw.min) ? raw.min : undefined;
  const max = typeof raw.max === 'number' && Number.isFinite(raw.max) ? raw.max : undefined;
  const zeroAllowed = typeof raw.zero_allowed === 'boolean'
    ? raw.zero_allowed
    : typeof raw.zeroAllowed === 'boolean'
      ? raw.zeroAllowed
      : undefined;
  const dynamicAllowed = typeof raw.dynamic_allowed === 'boolean'
    ? raw.dynamic_allowed
    : typeof raw.dynamicAllowed === 'boolean'
      ? raw.dynamicAllowed
      : undefined;

  if ((!levels || levels.length === 0) && !min && !max && !zeroAllowed && !dynamicAllowed) {
    return undefined;
  }
  return {
    ...(levels && levels.length > 0 ? { levels } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(zeroAllowed !== undefined ? { zeroAllowed } : {}),
    ...(dynamicAllowed !== undefined ? { dynamicAllowed } : {}),
  };
}

export async function readGlobalModelMappings(): Promise<GlobalModelMapping[]> {
  try {
    const raw = await managementApi.get<unknown>(MAPPINGS_PATH);
    if (!Array.isArray(raw)) return [];
    return raw.map(parseMappingItem).filter((item): item is GlobalModelMapping => item !== null);
  } catch (error) {
    if (isNotFoundError(error)) return [];
    throw error;
  }
}

export async function readExposeOnlyMappedModels(): Promise<boolean> {
  try {
    const raw = await managementApi.get<unknown>(EXPOSE_ONLY_PATH);
    return raw === true;
  } catch (error) {
    if (isNotFoundError(error)) return false;
    throw error;
  }
}

export async function readGlobalModelMappingConfig(): Promise<GlobalModelMappingConfig> {
  const [mappings, exposeOnlyMappedModels] = await Promise.all([
    readGlobalModelMappings(),
    readExposeOnlyMappedModels(),
  ]);
  return { exposeOnlyMappedModels, mappings };
}

export async function saveGlobalModelMappings(mappings: GlobalModelMapping[]): Promise<GlobalModelMapping[]> {
  const normalized = normalizeMappingsForSave(mappings);
  if (normalized.length === 0) {
    try {
      await managementApi.delete(MAPPINGS_PATH);
    } catch (error) {
      if (!isNotFoundError(error)) {
        await managementApi.put(MAPPINGS_PATH, []);
      }
    }
    return [];
  }

  const payload = normalized.map((entry) => ({
    name: entry.name,
    target: entry.target,
    ...(entry.enabled ? {} : { enabled: false }),
    ...(entry.displayName ? { 'display-name': entry.displayName } : {}),
    ...(entry.thinking ? { thinking: entry.thinking } : {}),
  }));
  await managementApi.put(MAPPINGS_PATH, payload);
  return normalized;
}

export async function saveExposeOnlyMappedModels(enabled: boolean): Promise<boolean> {
  if (enabled) {
    await managementApi.put(EXPOSE_ONLY_PATH, true);
    return true;
  }
  try {
    await managementApi.delete(EXPOSE_ONLY_PATH);
  } catch (error) {
    if (!isNotFoundError(error)) {
      await managementApi.put(EXPOSE_ONLY_PATH, false);
    }
  }
  return false;
}

export async function saveGlobalModelMappingConfig(
  config: GlobalModelMappingConfig,
): Promise<GlobalModelMappingConfig> {
  const mappings = await saveGlobalModelMappings(config.mappings);
  const hasActive = mappings.some((entry) => entry.enabled);
  const exposeOnlyMappedModels = await saveExposeOnlyMappedModels(config.exposeOnlyMappedModels && hasActive);
  return { exposeOnlyMappedModels, mappings };
}

export async function readAvailableTargetModels(): Promise<TargetModelOption[]> {
  try {
    const raw = await managementApi.get<unknown>(AVAILABLE_MODELS_PATH);
    const list = isRecord(raw) && Array.isArray(raw.models) ? raw.models : [];
    const parsed: TargetModelOption[] = [];
    for (const item of list) {
      if (!isRecord(item)) continue;
      const id = readString(item, 'id', 'name').trim();
      if (!id) continue;
      const alias = readString(item, 'display_name', 'displayName').trim() || undefined;
      const thinking = parseThinkingSupport(item.thinking);
      parsed.push({
        name: id,
        ...(alias ? { alias } : {}),
        ...(thinking ? { thinking } : {}),
      });
    }
    return parsed;
  } catch (error) {
    if (!isNotFoundError(error)) {
      throw error;
    }
  }

  // Fallback for older core versions that do not expose /routing/available-models yet.
  const raw = await invoke<CoreHealthModel[]>('get_core_models');
  return raw
    .map((item) => ({
      name: item.name.trim(),
      alias: item.displayName?.trim() || undefined,
    }))
    .filter((item) => item.name.length > 0);
}

export function normalizeMappingsForSave(mappings: GlobalModelMapping[]): GlobalModelMapping[] {
  return mappings
    .map((entry) => {
      const thinking = normalizeMappingThinking(entry.thinking);
      return {
        name: entry.name.trim(),
        target: entry.target.trim(),
        enabled: entry.enabled,
        ...(entry.displayName?.trim() ? { displayName: entry.displayName.trim() } : {}),
        ...(thinking ? { thinking } : {}),
      };
    })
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

export function validateModelMappingConfig(config: GlobalModelMappingConfig): ModelMappingValidationError | null {
  const mappingError = validateModelMappings(config.mappings);
  if (mappingError) return mappingError;
  if (config.exposeOnlyMappedModels) {
    const activeCount = normalizeMappingsForSave(config.mappings).filter((item) => item.enabled).length;
    if (activeCount === 0) {
      return { code: 'expose-only-empty' };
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
      && (item.thinking ?? '') === (b[index].thinking ?? '')
  ));
}

export function areMappingConfigsEqual(
  left: GlobalModelMappingConfig,
  right: GlobalModelMappingConfig,
): boolean {
  return left.exposeOnlyMappedModels === right.exposeOnlyMappedModels
    && areMappingsEqual(left.mappings, right.mappings);
}
