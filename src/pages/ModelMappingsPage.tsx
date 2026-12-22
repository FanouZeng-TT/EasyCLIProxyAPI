import { useCallback, useEffect, useMemo, useState } from 'react';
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
} from 'lucide-react';
import { MessageNotice } from '../appNotice';
import { AgentModelPicker } from '../components/AgentModelPicker';
import { EmptyState } from '../components/EmptyState';
import { Select } from '../components/Select';
import { Switch } from '../components/Switch';
import { useI18n } from '../i18n';
import { APP_NAVIGATION_REQUEST_EVENT, type AppNavigationRequest } from '../navigation';
import {
  areMappingConfigsEqual,
  MODEL_MAPPING_THINKING_OPTIONS,
  normalizeMappingThinking,
  readAvailableTargetModels,
  readGlobalModelMappingConfig,
  saveGlobalModelMappingConfig,
  validateModelMappingConfig,
  type GlobalModelMapping,
  type GlobalModelMappingConfig,
  type ModelMappingThinking,
  type ModelMappingValidationError,
  type TargetModelOption,
} from '../services/modelMappings';
import './ModelMappingsPage.css';

type MappingDraftRow = {
  id: string;
  name: string;
  target: string;
  thinking: ModelMappingThinking;
  enabled: boolean;
  displayName?: string;
};

let nextRowCounter = 1;
const createRowId = () => `global-mapping-row-${nextRowCounter++}`;

function toDraftRows(mappings: GlobalModelMapping[]): MappingDraftRow[] {
  return mappings.map((item) => ({
    id: createRowId(),
    name: item.name,
    target: item.target,
    thinking: normalizeMappingThinking(item.thinking),
    enabled: item.enabled,
    ...(item.displayName ? { displayName: item.displayName } : {}),
  }));
}

function toMappingsFromRows(rows: MappingDraftRow[]): GlobalModelMapping[] {
  return rows.map((row) => ({
    name: row.name,
    target: row.target,
    enabled: row.enabled,
    ...(row.displayName ? { displayName: row.displayName } : {}),
    ...(row.thinking ? { thinking: row.thinking } : {}),
  }));
}

export function ModelMappingsPage() {
  const { t } = useI18n();
  const [savedConfig, setSavedConfig] = useState<GlobalModelMappingConfig>({
    exposeOnlyMappedModels: false,
    mappings: [],
  });
  const [exposeOnlyMappedModels, setExposeOnlyMappedModels] = useState(false);
  const [rows, setRows] = useState<MappingDraftRow[]>([]);
  const [availableModels, setAvailableModels] = useState<TargetModelOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedName, setCopiedName] = useState('');

  const draftConfig = useMemo<GlobalModelMappingConfig>(
    () => ({
      exposeOnlyMappedModels,
      mappings: toMappingsFromRows(rows),
    }),
    [exposeOnlyMappedModels, rows],
  );
  const dirty = useMemo(
    () => !areMappingConfigsEqual(savedConfig, draftConfig),
    [savedConfig, draftConfig],
  );
  const validationError = useMemo(
    () => validateModelMappingConfig(draftConfig),
    [draftConfig],
  );
  const activeCount = useMemo(
    () => draftConfig.mappings.filter((item) => item.enabled && item.name.trim() && item.target.trim()).length,
    [draftConfig.mappings],
  );

  const baseTargetModels = useMemo(() => {
    const mappedNames = new Set(savedConfig.mappings.map((item) => item.name.trim().toLowerCase()));
    return availableModels.filter((model) => {
      const lower = model.name.trim().toLowerCase();
      if (!mappedNames.has(lower)) return true;
      return !(model.alias && model.alias.includes(' → '));
    });
  }, [availableModels, savedConfig.mappings]);

  const targetModelByKey = useMemo(() => {
    const map = new Map<string, TargetModelOption>();
    for (const model of baseTargetModels) {
      map.set(model.name.trim().toLowerCase(), model);
    }
    return map;
  }, [baseTargetModels]);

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
      case 'expose-only-empty':
        return t('modelMappings.validation.exposeOnlyEmpty');
    }
  }, [t]);

  const thinkingOptionLabel = useCallback((value: ModelMappingThinking): string => {
    switch (value) {
      case '':
        return t('modelMappings.thinking.inherit');
      case 'none':
        return t('modelMappings.thinking.none');
      case 'minimal':
        return t('modelMappings.thinking.minimal');
      case 'low':
        return t('modelMappings.thinking.low');
      case 'medium':
        return t('modelMappings.thinking.medium');
      case 'high':
        return t('modelMappings.thinking.high');
      case 'xhigh':
        return t('modelMappings.thinking.xhigh');
      case 'max':
        return t('modelMappings.thinking.max');
      case 'auto':
        return 'auto';
    }
  }, [t]);

  const targetThinkingHint = useCallback((target: string): string => {
    const trimmed = target.trim();
    if (!trimmed) return '';
    const info = targetModelByKey.get(trimmed.toLowerCase());
    const support = info?.thinking;
    if (support?.levels && support.levels.length > 0) {
      return t('modelMappings.thinking.hintLevels', { levels: support.levels.join(' / ') });
    }
    if (support && ((support.min ?? 0) > 0 || (support.max ?? 0) > 0)) {
      return t('modelMappings.thinking.hintBudget', {
        min: support.min ?? 0,
        max: support.max ?? 0,
      });
    }
    return t('modelMappings.thinking.hintPassthrough');
  }, [t, targetModelByKey]);

  const applyLoadedConfig = useCallback((nextConfig: GlobalModelMappingConfig) => {
    setSavedConfig(nextConfig);
    setExposeOnlyMappedModels(nextConfig.exposeOnlyMappedModels);
    setRows(toDraftRows(nextConfig.mappings));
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
      const [config, models] = await Promise.all([
        readGlobalModelMappingConfig(),
        readAvailableTargetModels(),
      ]);
      applyLoadedConfig(config);
      setAvailableModels(models);
    } catch (requestError) {
      setError(String(requestError));
    } finally {
      setLoading(false);
    }
  }, [applyLoadedConfig]);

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
      const persisted = await saveGlobalModelMappingConfig(draftConfig);
      applyLoadedConfig(persisted);
      setNotice(t('modelMappings.saved'));
      void refreshModels();
    } catch (requestError) {
      setError(String(requestError));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    applyLoadedConfig(savedConfig);
    setError('');
    setNotice('');
  };

  const handleAddRow = () => {
    setNotice('');
    setError('');
    setRows((prev) => [
      ...prev,
      { id: createRowId(), name: '', target: '', thinking: '', enabled: true },
    ]);
  };

  const pickerModelsForRow = useCallback((row: MappingDraftRow) => {
    const excluded = row.name.trim().toLowerCase();
    if (!excluded) return baseTargetModels;
    return baseTargetModels.filter((model) => model.name.trim().toLowerCase() !== excluded);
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
            {exposeOnlyMappedModels ? (
              <span className="model-mappings-pill active">
                {t('modelMappings.exposeOnly.badgeOn')}
              </span>
            ) : null}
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
        <>
          <section className="panel model-mappings-mode-card">
            <div className="model-mappings-mode-copy">
              <h2>{t('modelMappings.exposeOnly.title')}</h2>
              <p>{t('modelMappings.exposeOnly.description')}</p>
            </div>
            <Switch
              checked={exposeOnlyMappedModels}
              disabled={saving}
              aria-label={t('modelMappings.exposeOnly.title')}
              onChange={(event) => {
                const checked = event.target.checked;
                setNotice('');
                setError('');
                setExposeOnlyMappedModels(checked);
              }}
            />
          </section>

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
                  <span>{t('modelMappings.table.colThinking')}</span>
                  <span>{t('modelMappings.table.colAction')}</span>
                </div>

                <div className="model-mappings-rows">
                  {rows.map((row) => {
                    const trimmedName = row.name.trim();
                    const hint = targetThinkingHint(row.target);
                    return (
                      <article
                        key={row.id}
                        className={`model-mapping-row${!row.enabled ? ' is-disabled' : ''}`}
                      >
                        <div className="model-mapping-name-box">
                          <input
                            type="text"
                            className="model-mapping-name-input"
                            value={row.name}
                            disabled={saving}
                            maxLength={240}
                            placeholder={t('modelMappings.table.namePlaceholder')}
                            onChange={(event) => {
                              const value = event.target.value;
                              setNotice('');
                              setError('');
                              setRows((prev) => prev.map((item) => (
                                item.id === row.id ? { ...item, name: value } : item
                              )));
                            }}
                          />
                          {trimmedName ? (
                            <button
                              type="button"
                              className="icon-button quiet"
                              title={copiedName === trimmedName ? t('modelMappings.copied') : t('modelMappings.copy', { name: trimmedName })}
                              aria-label={t('modelMappings.copy', { name: trimmedName })}
                              onClick={() => void handleCopy(trimmedName)}
                            >
                              {copiedName === trimmedName ? <Check size={13} /> : <Copy size={13} />}
                            </button>
                          ) : null}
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

                        <div className="model-mapping-thinking">
                          <Select
                            value={row.thinking}
                            disabled={saving}
                            aria-label={`${trimmedName || 'mapping'} ${t('modelMappings.table.colThinking')}`}
                            onChange={(event) => {
                              const nextThinking = normalizeMappingThinking(event.target.value);
                              setNotice('');
                              setError('');
                              setRows((prev) => prev.map((item) => (
                                item.id === row.id ? { ...item, thinking: nextThinking } : item
                              )));
                            }}
                          >
                            {MODEL_MAPPING_THINKING_OPTIONS.map((option) => (
                              <option key={option || 'inherit'} value={option}>
                                {thinkingOptionLabel(option)}
                              </option>
                            ))}
                          </Select>
                          {hint ? <span className="model-mapping-thinking-hint">{hint}</span> : null}
                        </div>

                        <div className="model-mapping-controls">
                          <Switch
                            checked={row.enabled}
                            disabled={saving}
                            aria-label={`${trimmedName || 'mapping'} ${row.enabled ? t('modelMappings.enabled') : t('modelMappings.disabled')}`}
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
                    );
                  })}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </section>
  );
}
