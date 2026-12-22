import { describe, expect, test } from 'bun:test';
import {
  areMappingConfigsEqual,
  areMappingsEqual,
  normalizeMappingThinking,
  normalizeMappingsForSave,
  validateModelMappingConfig,
  validateModelMappings,
} from '../src/services/modelMappings';

describe('modelMappings service helpers', () => {
  test('normalizes 1-to-1 mappings and thinking depth values', () => {
    expect(normalizeMappingThinking('')).toBe('');
    expect(normalizeMappingThinking('inherit')).toBe('');
    expect(normalizeMappingThinking(' HIGH ')).toBe('high');
    expect(normalizeMappingThinking('unknown')).toBe('');

    const normalized = normalizeMappingsForSave([
      { name: ' opus ', target: ' trae_gpt-6.1-sol ', enabled: true, thinking: 'high' },
      { name: ' sonnet ', target: ' claude-sonnet-4-6 ', enabled: true, thinking: '' },
      { name: ' ', target: ' ', enabled: true },
    ]);
    expect(normalized).toEqual([
      { name: 'opus', target: 'trae_gpt-6.1-sol', enabled: true, thinking: 'high' },
      { name: 'sonnet', target: 'claude-sonnet-4-6', enabled: true },
    ]);
  });

  test('detects self-mapping, duplicates, spaces, missing target/name, and cycles', () => {
    expect(validateModelMappings([
      { name: 'opus', target: 'OPUS', enabled: true },
    ])?.code).toBe('self-mapping');

    expect(validateModelMappings([
      { name: 'opus', target: 'a', enabled: true },
      { name: 'OPUS', target: 'b', enabled: true },
    ])?.code).toBe('duplicate-name');

    expect(validateModelMappings([
      { name: 'bad name', target: 'a', enabled: true },
    ])?.code).toBe('invalid-name');

    expect(validateModelMappings([
      { name: '', target: 'a', enabled: true },
    ])?.code).toBe('empty-name');

    expect(validateModelMappings([
      { name: 'opus', target: '', enabled: true },
    ])?.code).toBe('empty-target');

    expect(validateModelMappings([
      { name: 'a', target: 'b', enabled: true },
      { name: 'b', target: 'a', enabled: true },
    ])?.code).toBe('cycle');
  });

  test('blocks enabling expose-only mode when no active mapping exists', () => {
    expect(validateModelMappingConfig({
      exposeOnlyMappedModels: true,
      mappings: [],
    })?.code).toBe('expose-only-empty');

    expect(validateModelMappingConfig({
      exposeOnlyMappedModels: true,
      mappings: [{ name: 'opus', target: 'claude-opus-4-6', enabled: false }],
    })?.code).toBe('expose-only-empty');

    expect(validateModelMappingConfig({
      exposeOnlyMappedModels: true,
      mappings: [{ name: 'opus', target: 'claude-opus-4-6', enabled: true, thinking: 'high' }],
    })).toBeNull();
  });

  test('ignores disabled entries for cycle detection and compares config equality cleanly', () => {
    expect(validateModelMappings([
      { name: 'a', target: 'b', enabled: true },
      { name: 'b', target: 'a', enabled: false },
    ])).toBeNull();

    expect(areMappingsEqual(
      [{ name: ' opus ', target: ' model-b ', enabled: true, thinking: 'high' }],
      normalizeMappingsForSave([{ name: 'opus', target: 'model-b', enabled: true, thinking: 'high' }]),
    )).toBe(true);

    expect(areMappingConfigsEqual(
      { exposeOnlyMappedModels: false, mappings: [{ name: 'opus', target: 'm1', enabled: true }] },
      { exposeOnlyMappedModels: true, mappings: [{ name: 'opus', target: 'm1', enabled: true }] },
    )).toBe(false);

    expect(areMappingConfigsEqual(
      { exposeOnlyMappedModels: false, mappings: [{ name: 'opus', target: 'm1', enabled: true, thinking: 'low' }] },
      { exposeOnlyMappedModels: false, mappings: [{ name: 'opus', target: 'm1', enabled: true, thinking: 'high' }] },
    )).toBe(false);
  });
});
