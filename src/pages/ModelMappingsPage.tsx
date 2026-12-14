import { useCallback, useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Copy,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { MessageNotice } from '../appNotice';
import { AgentModelPicker } from '../components/AgentModelPicker';
import { EmptyState } from '../components/EmptyState';
import { Switch } from '../components/Switch';
import { useI18n } from '../i18n';
import { APP_NAVIGATION_REQUEST_EVENT, type AppNavigationRequest } from '../navigation';
import type { ModelOption } from '../services/modelService';
import {
  areMappingsEqual,
  flattenModelMappingGroups,
  groupModelMappings,
  readAvailableTargetModels,
  readGlobalModelMappings,
  saveGlobalModelMappings,
  splitLogicalNameTokens,
  validateModelMappings,
  type GlobalModelMapping,
  type ModelMappingGroup,
  type ModelMappingValidationError,
} from '../services/modelMappings';
import './ModelMappingsPage.css';

type MappingDraftRow = {
  id: string;
  names: string[];
  pendingInput: string;
  target: string;
  enabled: boolean;
};

let nextRowCounter = 1;
const createRowId = () => `global-mapping-group-${nextRowCounter++}`;

function toDraftRows(mappings: GlobalModelMapping[]): MappingDraftRow[] {
  return groupModelMappings(mappings).map((group) => ({
    id: createRowId(),
    names: [...group.names],
    pendingInput: '',
    target: group.target,
    enabled: group.enabled,
  }));
}

function effectiveGroupFromRow(row: MappingDraftRow): ModelMappingGroup {
  const names = [...row.names];
  const pendingTokens = splitLogicalNameTokens(row.pendingInput);
  for (const token of pendingTokens) {
    if (!names.some((existing) => existing.toLowerCase() === token.toLowerCase())) {
      names.push(token);
    }
  }
  return {
    names,
    target: row.target,
    enabled: row.enabled,
  };
}

function appendUniqueNames(current: string[], tokens: string[]): string[] {
  if (tokens.length === 0) return current;
  const next = [...current];
  for (const token of tokens) {
    if (!next.some((existing) => existing.toLowerCase() === token.toLowerCase())) {
      next.push(token);
    }
  }
  return next;
}

export function ModelMappingsPage() {
  const { t } = useI18n();
  const [savedMappings, setSavedMappings] = useState<GlobalModelMapping[]>([]);
  const [rows, setRows] = useState<MappingDraftRow[]>([]);
  const [availableModels, setAvailableModels] = useState<ModelOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedName, setCopiedName] = useState('');

  const draftMappings = useMemo(
    () => flattenModelMappingGroups(rows.map(effectiveGroupFromRow)),
    [rows],
  );
  const dirty = useMemo(
    () => !areMappingsEqual(savedMappings, draftMappings),
    [savedMappings, draftMappings],
  );
  const validationError = useMemo(
    () => validateModelMappings(draftMappings),
    [draftMappings],
  );
  const activeCount = useMemo(
    () => draftMappings.filter((item) => item.enabled && item.name && item.target).length,
    [draftMappings],
  );

  const baseTargetModels = useMemo(() => {
    const mappedNames = new Set(savedMappings.map((item) => item.name.trim().toLowerCase()));
    return availableModels.filter((model) => {
      const lower = model.name.trim().toLowerCase();
      if (!mappedNames.has(lower)) return true;
      return !(model.alias && model.alias.includes(' → '));
    });
  }, [availableModels, savedMappings]);

  const formatValidationError = useCallback((err: ModelMappingValidationError | null): string => {
    if (!err) return '';
    switch (err.code) {
      case 'empty-name':
        return t('modelMappings.validation.emptyName');
      case 'invalid-name':
        return t('modelMappings.validation.invalidName', { name: err.name });
      case 'empty-target':
        return t('modelMappings.validation.emptyTarget', { name: err.name });
      case 'self-mapping':
        return t('modelMappings.validation.selfMapping', { name: err.name });
      case 'duplicate-name':
        return t('modelMappings.validation.duplicateName', { name: err.name });
      case 'cycle':
        return t('modelMappings.validation.cycle', { name: err.name });
    }
  }, [t]);

  const applyLoadedMappings = useCallback((nextMappings: GlobalModelMapping[]) => {
    setSavedMappings(nextMappings);
    setRows(toDraftRows(nextMappings));
  }, []);

  const refreshModels = useCallback(async () => {
    setModelsLoading(true);
    try {
      const models = await readAvailableTargetModels();
      setAvailableModels(models);
    } catch (requestError) {
      setError(String(requestError));
    } finally {
      setModelsLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const [mappings, models] = await Promise.all([
        readGlobalModelMappings(),
        readAvailableTargetModels(),
      ]);
      applyLoadedMappings(mappings);
      setAvailableModels(models);
    } catch (requestError) {
      setError(String(requestError));
    } finally {
      setLoading(false);
    }
  }, [applyLoadedMappings]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onNavigate = (event: Event) => {
      if (saving || (dirty && !window.confirm(t('modelMappings.leave')))) {
        (event as AppNavigationRequest).preventDefault();
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty || saving) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener(APP_NAVIGATION_REQUEST_EVENT, onNavigate);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener(APP_NAVIGATION_REQUEST_EVENT, onNavigate);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [dirty, saving, t]);

  const handleCopy = useCallback(async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      await navigator.clipboard.writeText(trimmed);
      setCopiedName(trimmed);
      window.setTimeout(() => {
        setCopiedName((current) => (current === trimmed ? '' : current));
      }, 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }, []);

  const commitRowInput = useCallback((rowId: string, rawText?: string) => {
    setNotice('');
    setError('');
    setRows((prev) => prev.map((item) => {
      if (item.id !== rowId) return item;
      const source = rawText ?? item.pendingInput;
      const tokens = splitLogicalNameTokens(source);
      if (tokens.length === 0) {
        return item.pendingInput ? { ...item, pendingInput: '' } : item;
      }
      return {
        ...item,
        names: appendUniqueNames(item.names, tokens),
        pendingInput: '',
      };
    }));
  }, []);

  const handleTagKeyDown = useCallback((row: MappingDraftRow, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' || event.key === ',' || event.key === '，' || event.key === ' ') {
      if (row.pendingInput.trim()) {
        event.preventDefault();
        commitRowInput(row.id);
      } else if (event.key === ',' || event.key === '，' || event.key === ' ') {
        event.preventDefault();
      }
      return;
    }
    if (event.key === 'Backspace' && !row.pendingInput && row.names.length > 0) {
      event.preventDefault();
      setNotice('');
      setError('');
      setRows((prev) => prev.map((item) => (
        item.id === row.id ? { ...item, names: item.names.slice(0, -1) } : item
      )));
    }
  }, [commitRowInput]);

  const handleTagPaste = useCallback((rowId: string, event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text');
    if (/[\s,，;；\r\n]/.test(pasted)) {
      event.preventDefault();
      const tokens = splitLogicalNameTokens(pasted);
      if (tokens.length > 0) {
        setNotice('');
        setError('');
        setRows((prev) => prev.map((item) => (
          item.id === rowId
            ? { ...item, names: appendUniqueNames(item.names, [...splitLogicalNameTokens(item.pendingInput), ...tokens]), pendingInput: '' }
            : item
        )));
      }
    }
  }, []);

  const handleSave = async () => {
    if (saving || !dirty) return;
    if (validationError) {
      setError(formatValidationError(validationError));
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const persisted = await saveGlobalModelMappings(draftMappings);
      applyLoadedMappings(persisted);
      setNotice(t('modelMappings.saved'));
      void refreshModels();
    } catch (requestError) {
      setError(String(requestError));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    applyLoadedMappings(savedMappings);
    setError('');
    setNotice('');
  };

  const handleAddRow = () => {
    setNotice('');
    setError('');
    setRows((prev) => [...prev, { id: createRowId(), names: [], pendingInput: '', target: '', enabled: true }]);
  };

  const pickerModelsForRow = useCallback((row: MappingDraftRow) => {
    const group = effectiveGroupFromRow(row);
    const excluded = new Set(group.names.map((name) => name.trim().toLowerCase()).filter(Boolean));
    if (excluded.size === 0) return baseTargetModels;
    return baseTargetModels.filter((model) => !excluded.has(model.name.trim().toLowerCase()));
  }, [baseTargetModels]);

  return (
    <section className="page model-mappings-page" aria-busy={loading || saving}>
      <header className="model-mappings-header">
        <div className="model-mappings-heading">
          <h1>
            <ArrowLeftRight size={22} />
            {t('modelMappings.title')}
          </h1>
          <p>{t('modelMappings.description')}</p>
          <div className="model-mappings-meta">
            <span className={`model-mappings-pill${activeCount > 0 ? ' active' : ''}`}>
              {t('modelMappings.activeCount', { count: activeCount })}
            </span>
            <span className="model-mappings-pill">
              {t('modelMappings.modelCount', { count: baseTargetModels.length })}
            </span>
            {dirty ? (
              <span className="model-mappings-pill active">{t('modelMappings.dirty')}</span>
            ) : null}
          </div>
        </div>

        <div className="model-mappings-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={loading || saving}
            onClick={() => {
              if (!dirty || window.confirm(t('modelMappings.leave'))) {
                void loadAll();
              }
            }}
          >
            <RefreshCw size={15} />
            {t('modelMappings.refresh')}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={!dirty || saving}
            onClick={handleReset}
          >
            <RotateCcw size={15} />
            {t('modelMappings.reset')}
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={!dirty || saving || Boolean(validationError)}
            onClick={() => void handleSave()}
          >
            <Save size={15} />
            {saving ? t('modelMappings.saving') : t('modelMappings.save')}
          </button>
        </div>
      </header>

      {error ? <MessageNotice tone="error" message={error} onDismiss={() => setError('')} /> : null}
      {!error && dirty && validationError ? (
        <MessageNotice tone="error" message={formatValidationError(validationError)} />
      ) : null}
      {notice ? <MessageNotice tone="success" message={notice} onDismiss={() => setNotice('')} /> : null}

      {loading ? (
        <section className="panel">
          <EmptyState title={t('modelMappings.loading')} />
        </section>
      ) : (
        <section className="panel model-mappings-panel">
          <div className="model-mappings-panel-head">
            <div>
              <h2>{t('modelMappings.table.title')}</h2>
              <p>{t('modelMappings.table.subtitle')}</p>
            </div>
            <button
              type="button"
              className="secondary-button compact-button"
              disabled={saving}
              onClick={handleAddRow}
            >
              <Plus size={15} />
              {t('modelMappings.table.add')}
            </button>
          </div>

          {rows.length === 0 ? (
            <EmptyState variant="box" title={t('modelMappings.table.emptyTitle')}>
              {t('modelMappings.table.emptyDescription')}
            </EmptyState>
          ) : (
            <>
              <div className="model-mappings-table-head" aria-hidden="true">
                <span>{t('modelMappings.table.colLogical')}</span>
                <span />
                <span>{t('modelMappings.table.colTarget')}</span>
                <span>{t('modelMappings.table.colAction')}</span>
              </div>

              <div className="model-mappings-rows">
                {rows.map((row) => (
                  <article
                    key={row.id}
                    className={`model-mapping-row${!row.enabled ? ' is-disabled' : ''}`}
                  >
                    <div className="model-mapping-tags-box">
                      {row.names.map((name) => (
                        <span key={name} className="model-mapping-tag">
                          <button
                            type="button"
                            className="model-mapping-tag-copy"
                            title={copiedName === name ? t('modelMappings.copied') : t('modelMappings.copy', { name })}
                            onClick={() => void handleCopy(name)}
                          >
                            <span>{name}</span>
                            {copiedName === name ? <Check size={12} /> : <Copy size={11} />}
                          </button>
                          <button
                            type="button"
                            className="model-mapping-tag-remove"
                            disabled={saving}
                            aria-label={t('modelMappings.table.removeTag', { name })}
                            title={t('modelMappings.table.removeTag', { name })}
                            onClick={() => {
                              setNotice('');
                              setError('');
                              setRows((prev) => prev.map((item) => (
                                item.id === row.id
                                  ? { ...item, names: item.names.filter((existing) => existing !== name) }
                                  : item
                              )));
                            }}
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                      <input
                        type="text"
                        className="model-mapping-tag-input"
                        value={row.pendingInput}
                        disabled={saving}
                        maxLength={240}
                        placeholder={
                          row.names.length === 0
                            ? t('modelMappings.table.namePlaceholder')
                            : t('modelMappings.table.namePlaceholderMore')
                        }
                        onChange={(event) => {
                          const value = event.target.value;
                          setNotice('');
                          setError('');
                          setRows((prev) => prev.map((item) => (
                            item.id === row.id ? { ...item, pendingInput: value } : item
                          )));
                        }}
                        onKeyDown={(event) => handleTagKeyDown(row, event)}
                        onPaste={(event) => handleTagPaste(row.id, event)}
                        onBlur={() => commitRowInput(row.id)}
                      />
                    </div>

                    <span className="model-mapping-arrow" aria-hidden="true">
                      <ArrowRight size={15} />
                    </span>

                    <div className="model-mapping-target">
                      <AgentModelPicker
                        models={pickerModelsForRow(row)}
                        value={row.target}
                        loading={modelsLoading}
                        disabled={saving}
                        allowCustomValue
                        preserveValue
                        onRefresh={() => void refreshModels()}
                        onChange={(nextTarget) => {
                          setNotice('');
                          setError('');
                          setRows((prev) => prev.map((item) => (
                            item.id === row.id ? { ...item, target: nextTarget } : item
                          )));
                        }}
                      />
                    </div>

                    <div className="model-mapping-controls">
                      <Switch
                        checked={row.enabled}
                        disabled={saving}
                        aria-label={`${row.names.join(',') || 'mapping'} ${row.enabled ? t('modelMappings.enabled') : t('modelMappings.disabled')}`}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setNotice('');
                          setError('');
                          setRows((prev) => prev.map((item) => (
                            item.id === row.id ? { ...item, enabled: checked } : item
                          )));
                        }}
                      />
                      <button
                        type="button"
                        className="icon-button quiet"
                        disabled={saving}
                        title={t('modelMappings.table.remove')}
                        aria-label={t('modelMappings.table.remove')}
                        onClick={() => {
                          setNotice('');
                          setError('');
                          setRows((prev) => prev.filter((item) => item.id !== row.id));
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      )}
    </section>
  );
}
