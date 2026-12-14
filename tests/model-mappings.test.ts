import { describe, expect, test } from 'bun:test';
import {
  areMappingsEqual,
  flattenModelMappingGroups,
  groupModelMappings,
  normalizeMappingsForSave,
  splitLogicalNameTokens,
  validateModelMappings,
} from '../src/services/modelMappings';

describe('modelMappings service helpers', () => {
  test('groups multiple logical names sharing the same target and enabled state and flattens back', () => {
    const flat = [
      { name: 'opus', target: 'provider-a/model-pro', enabled: true },
      { name: 'sonnet', target: 'provider-a/model-pro', enabled: true },
      { name: 'haiku', target: 'provider-b/model-fast', enabled: true },
      { name: 'fable', target: 'provider-a/model-pro', enabled: false },
    ];
    const groups = groupModelMappings(flat);
    expect(groups).toEqual([
      { names: ['opus', 'sonnet'], target: 'provider-a/model-pro', enabled: true },
      { names: ['haiku'], target: 'provider-b/model-fast', enabled: true },
      { names: ['fable'], target: 'provider-a/model-pro', enabled: false },
    ]);
    expect(flattenModelMappingGroups(groups)).toEqual(flat);
  });

  test('splits multi-name input tokens by commas, spaces, semicolons, and newlines', () => {
    expect(splitLogicalNameTokens('opus, sonnet，haiku; subagent-explore\nfable')).toEqual([
      'opus',
      'sonnet',
      'haiku',
      'subagent-explore',
      'fable',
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

    expect(validateModelMappings(flattenModelMappingGroups([
      { names: [], target: 'a', enabled: true },
    ]))?.code).toBe('empty-name');

    expect(validateModelMappings(flattenModelMappingGroups([
      { names: ['opus', 'sonnet'], target: '', enabled: true },
    ]))?.code).toBe('empty-target');

    expect(validateModelMappings([
      { name: 'a', target: 'b', enabled: true },
      { name: 'b', target: 'a', enabled: true },
    ])?.code).toBe('cycle');
  });

  test('ignores disabled entries for cycle detection and compares equality cleanly', () => {
    expect(validateModelMappings([
      { name: 'a', target: 'b', enabled: true },
      { name: 'b', target: 'a', enabled: false },
    ])).toBeNull();

    expect(areMappingsEqual(
      [{ name: ' opus ', target: ' model-b ', enabled: true }],
      normalizeMappingsForSave([{ name: 'opus', target: 'model-b', enabled: true }]),
    )).toBe(true);
  });
});
