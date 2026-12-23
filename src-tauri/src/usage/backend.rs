use rusqlite::types::Value as SqlValue;
use std::collections::{BTreeMap, HashMap, HashSet};

use super::sources::Source;

#[derive(Clone, Debug, Eq, PartialEq)]
pub(super) struct BackendIdentity {
    pub(super) key: String,
    pub(super) label: String,
    pub(super) provider: String,
    pub(super) namespace: Option<String>,
}

pub(super) fn normalize_provider(provider: &str) -> String {
    let trimmed = provider.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        "unknown".to_string()
    } else {
        trimmed
    }
}

pub(super) fn is_multi_relay_provider(provider_norm: &str) -> bool {
    matches!(
        provider_norm,
        "openai-compatibility" | "openai_compatibility" | "openai-compatible"
    ) || provider_norm.starts_with("openai-compatible-")
}

fn provider_aliases(provider_norm: &str) -> &'static [&'static str] {
    match provider_norm {
        "claude" | "anthropic" => &["claude", "anthropic"],
        "gemini" | "google" => &["gemini", "google"],
        "vertex" | "vertex-ai" => &["vertex", "vertex-ai", "google"],
        "codex" | "openai" => &["codex", "openai"],
        "xai" | "x-ai" | "grok" => &["xai", "x-ai", "grok"],
        "kimi" | "moonshot" => &["kimi", "moonshot"],
        "aistudio" | "ai-studio" => &["aistudio", "ai-studio", "google"],
        _ => &[],
    }
}

pub(super) fn is_same_provider_alias(provider_norm: &str, namespace_norm: &str) -> bool {
    if provider_norm == namespace_norm {
        return true;
    }
    let aliases = provider_aliases(provider_norm);
    !aliases.is_empty() && aliases.contains(&namespace_norm)
}

fn is_valid_namespace(candidate: &str) -> bool {
    let bytes = candidate.as_bytes();
    if bytes.len() < 2 || bytes.len() > 24 {
        return false;
    }
    if !bytes[0].is_ascii_alphabetic() {
        return false;
    }
    bytes
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || *b == b'-')
}

/// Extract a leading backend/vendor namespace from a resolved model ID.
///
/// Supports both `<ns>/<model>` (e.g. `anthropic/claude-sonnet-4-5`) and
/// `<ns>_<model>` (e.g. `ark_gpt-6.2-sol`, `llmbox_gemini-4-neon`, `trae_seed-dogfooding-2.0`),
/// while guarding against false splits on versioned model stems (e.g. `gpt_4o`, `claude_3_5`)
/// and redundant provider prefixes (e.g. `anthropic/claude-*` when provider is already `claude`).
pub(super) fn extract_model_namespace(provider_norm: &str, model: &str) -> Option<String> {
    let trimmed = model.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Some((raw_ns, rest)) = trimmed.split_once('/') {
        if is_valid_namespace(raw_ns) && !rest.trim().is_empty() {
            let ns = raw_ns.to_ascii_lowercase();
            if !is_same_provider_alias(provider_norm, &ns) {
                return Some(ns);
            }
        }
    }

    if let Some((raw_ns, rest)) = trimmed.split_once('_') {
        let rest_trimmed = rest.trim();
        let rest_starts_alpha = rest_trimmed
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphabetic);
        if is_valid_namespace(raw_ns) && rest_starts_alpha {
            let ns = raw_ns.to_ascii_lowercase();
            if !is_same_provider_alias(provider_norm, &ns) {
                return Some(ns);
            }
        }
    }

    None
}

pub(super) fn format_backend_label(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "Unknown".to_string();
    }
    let lower = trimmed.to_ascii_lowercase();
    match lower.as_str() {
        "ark" => return "Ark".to_string(),
        "llmbox" => return "LLMBox".to_string(),
        "trae" => return "TRAE".to_string(),
        "byteproxy" => return "ByteProxy".to_string(),
        "claude" => return "Claude".to_string(),
        "anthropic" => return "Anthropic".to_string(),
        "codex" => return "Codex".to_string(),
        "openai" => return "OpenAI".to_string(),
        "openai-compatibility" | "openai_compatibility" | "openai-compatible" => {
            return "OpenAI Compatible".to_string()
        }
        "gemini" => return "Gemini".to_string(),
        "google" => return "Google".to_string(),
        "antigravity" => return "Antigravity".to_string(),
        "aistudio" | "ai-studio" => return "AI Studio".to_string(),
        "vertex" | "vertex-ai" => return "Vertex AI".to_string(),
        "xai" | "x-ai" => return "xAI".to_string(),
        "grok" => return "Grok".to_string(),
        "deepseek" => return "DeepSeek".to_string(),
        "openrouter" => return "OpenRouter".to_string(),
        "bedrock" => return "Bedrock".to_string(),
        "kimi" => return "Kimi".to_string(),
        "moonshot" => return "Moonshot".to_string(),
        "qwen" => return "Qwen".to_string(),
        "zhipu" | "glm" => return "GLM".to_string(),
        "unknown" => return "Unknown".to_string(),
        _ => {}
    }

    // Short alphanumeric codes containing a digit (e.g. `es1`, `v2`) read best in uppercase.
    if lower.len() <= 4
        && lower.bytes().all(|b| b.is_ascii_alphanumeric())
        && lower.bytes().any(|b| b.is_ascii_digit())
    {
        return lower.to_ascii_uppercase();
    }

    lower
        .split(['-', '_'])
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => {
                    let mut out = first.to_uppercase().collect::<String>();
                    out.push_str(chars.as_str());
                    out
                }
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Resolve the canonical backend identity for a usage record.
pub(super) fn resolve_backend(
    provider: &str,
    model: &str,
    auth_index: &str,
    sources: &HashMap<String, Source>,
) -> BackendIdentity {
    let provider_norm = normalize_provider(provider);

    if let Some(ns) = extract_model_namespace(&provider_norm, model) {
        return BackendIdentity {
            key: format!("backend:{provider_norm}:{ns}"),
            label: format_backend_label(&ns),
            provider: provider_norm,
            namespace: Some(ns),
        };
    }

    let trimmed_auth = auth_index.trim();
    if is_multi_relay_provider(&provider_norm) && !trimmed_auth.is_empty() {
        if let Some(source) = sources.get(trimmed_auth) {
            let label = source.label().trim();
            if !label.is_empty() && label != "—" {
                return BackendIdentity {
                    key: format!("auth:{trimmed_auth}"),
                    label: label.to_string(),
                    provider: provider_norm,
                    namespace: None,
                };
            }
        }
    }

    BackendIdentity {
        key: format!("backend:{provider_norm}"),
        label: format_backend_label(&provider_norm),
        provider: provider_norm,
        namespace: None,
    }
}

/// Resolve the non-auth backend identity (used for records without `auth_index`).
pub(super) fn resolve_unauthenticated_backend(provider: &str, model: &str) -> BackendIdentity {
    let provider_norm = normalize_provider(provider);
    if let Some(ns) = extract_model_namespace(&provider_norm, model) {
        BackendIdentity {
            key: format!("backend:{provider_norm}:{ns}"),
            label: format_backend_label(&ns),
            provider: provider_norm,
            namespace: Some(ns),
        }
    } else {
        BackendIdentity {
            key: format!("backend:{provider_norm}"),
            label: format_backend_label(&provider_norm),
            provider: provider_norm,
            namespace: None,
        }
    }
}

/// Disambiguate colliding short backend labels across distinct providers
/// (e.g. direct `OpenAI` vs `OpenRouter · OpenAI`).
pub(super) fn disambiguate_labels(entries: &mut [(String, String, String, Option<String>)]) {
    let mut label_counts: HashMap<String, HashSet<String>> = HashMap::new();
    for (key, label, _, _) in entries.iter() {
        label_counts
            .entry(label.to_ascii_lowercase())
            .or_default()
            .insert(key.clone());
    }
    for (_, label, provider, namespace) in entries.iter_mut() {
        let lower = label.to_ascii_lowercase();
        let collides = label_counts
            .get(&lower)
            .is_some_and(|keys| keys.len() > 1);
        if collides && namespace.is_some() {
            let parent = format_backend_label(provider);
            *label = format!("{label} · {parent}");
        }
    }
}

/// Group identical multi-relay source labels (e.g. two API keys for the same relay)
/// into a single `group:[...]` key matching `build_usage_filter`'s group syntax.
pub(super) fn merge_same_label_auth_keys(keys: &[String]) -> String {
    let mut unique: Vec<String> = keys.to_vec();
    unique.sort();
    unique.dedup();
    if unique.len() == 1 {
        unique.remove(0)
    } else {
        format!(
            "group:{}",
            serde_json::to_string(&unique).expect("string keys serialize")
        )
    }
}

fn escape_sql_like(value: &str) -> String {
    value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

/// Build SQL WHERE predicate & bound params for a `backend:<provider>` or
/// `backend:<provider>:<namespace>` upstream filter key, keeping 100% parity
/// with `extract_model_namespace`.
pub(super) fn push_backend_sql_filter(
    backend_spec: &str,
    clauses: &mut Vec<String>,
    params: &mut Vec<SqlValue>,
) {
    let mut parts = backend_spec.splitn(3, ':');
    let provider = parts.next().unwrap_or("").trim().to_ascii_lowercase();
    let namespace = parts.next().map(|value| value.trim().to_ascii_lowercase());
    let extra = parts.next();

    if provider.is_empty() || extra.is_some() {
        clauses.push("0 = 1".to_string());
        return;
    }

    if provider == "unknown" {
        clauses.push("(TRIM(provider) = '' OR LOWER(TRIM(provider)) = 'unknown')".to_string());
    } else {
        clauses.push("LOWER(TRIM(provider)) = ?".to_string());
        params.push(SqlValue::Text(provider.clone()));
    }

    if let Some(ns) = namespace {
        if !is_valid_namespace(&ns) || is_same_provider_alias(&provider, &ns) {
            clauses.push("0 = 1".to_string());
            return;
        }
        let escaped = escape_sql_like(&ns);
        let slash_like = format!("{escaped}/%");
        let underscore_like = format!("{escaped}\\_%");
        let ns_len = ns.len() as i64;
        // Mirrors `extract_model_namespace`:
        // 1) `<ns>/<non-empty rest>`
        // 2) `<ns>_<ascii-alpha><rest>` AND not already matched by a different valid `/` namespace
        //    (since `ns` contains no `/`, any `/` in `<ns>_...` appears after `_`, so the prefix
        //    before `/` contains `_` and therefore fails `is_valid_namespace`, meaning `<ns>_...`
        //    always resolves to `ns`).
        clauses.push(
            "((LOWER(TRIM(model)) LIKE ? ESCAPE '\\' AND LENGTH(TRIM(SUBSTR(TRIM(model), ?))) > 0) \
             OR (LOWER(TRIM(model)) LIKE ? ESCAPE '\\' AND SUBSTR(LOWER(TRIM(model)), ?, 1) BETWEEN 'a' AND 'z'))"
                .to_string(),
        );
        params.push(SqlValue::Text(slash_like));
        params.push(SqlValue::Integer(ns_len + 2));
        params.push(SqlValue::Text(underscore_like));
        params.push(SqlValue::Integer(ns_len + 2));
        return;
    }

    // `backend:<provider>` (no sub-namespace): exclude rows that resolve to any valid
    // non-alias sub-namespace under this provider.
    let mut alias_set: BTreeMap<&str, ()> = BTreeMap::new();
    alias_set.insert(provider.as_str(), ());
    for alias in provider_aliases(&provider) {
        alias_set.insert(*alias, ());
    }
    let alias_placeholders = std::iter::repeat("?")
        .take(alias_set.len())
        .collect::<Vec<_>>()
        .join(", ");

    let slash_ns_expr = "SUBSTR(LOWER(TRIM(model)), 1, INSTR(TRIM(model), '/') - 1)";
    let has_slash_ns = format!(
        "(INSTR(TRIM(model), '/') BETWEEN 3 AND 25 \
         AND {slash_ns_expr} GLOB '[a-z]*' \
         AND {slash_ns_expr} NOT GLOB '*[^a-z0-9-]*' \
         AND LENGTH(TRIM(SUBSTR(TRIM(model), INSTR(TRIM(model), '/') + 1))) > 0 \
         AND {slash_ns_expr} NOT IN ({alias_placeholders}))"
    );

    let underscore_ns_expr = "SUBSTR(LOWER(TRIM(model)), 1, INSTR(TRIM(model), '_') - 1)";
    let has_underscore_ns = format!(
        "(INSTR(TRIM(model), '_') BETWEEN 3 AND 25 \
         AND {underscore_ns_expr} GLOB '[a-z]*' \
         AND {underscore_ns_expr} NOT GLOB '*[^a-z0-9-]*' \
         AND SUBSTR(LOWER(TRIM(model)), INSTR(TRIM(model), '_') + 1, 1) BETWEEN 'a' AND 'z' \
         AND {underscore_ns_expr} NOT IN ({alias_placeholders}))"
    );

    clauses.push(format!("NOT ({has_slash_ns} OR {has_underscore_ns})"));
    for _ in 0..2 {
        for alias in alias_set.keys() {
            params.push(SqlValue::Text((*alias).to_string()));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::{params_from_iter, Connection};

    #[test]
    fn resolves_namespaces_and_avoids_false_splits() {
        let empty = HashMap::new();
        let cases = [
            ("byteproxy", "ark_gpt-6.2-sol", "backend:byteproxy:ark", "Ark"),
            (
                "byteproxy",
                "llmbox_deepseek-v4-flash-0731",
                "backend:byteproxy:llmbox",
                "LLMBox",
            ),
            (
                "byteproxy",
                "trae_seed-dogfooding-2.0",
                "backend:byteproxy:trae",
                "TRAE",
            ),
            ("byteproxy", "es1_orange_o46", "backend:byteproxy:es1", "ES1"),
            (
                "byteproxy",
                "deepseek-v4.1-flash",
                "backend:byteproxy",
                "ByteProxy",
            ),
            (
                "byteproxy",
                "ark_openai/gpt-5",
                "backend:byteproxy:ark",
                "Ark",
            ),
            (
                "openrouter",
                "anthropic/claude-sonnet-4-5",
                "backend:openrouter:anthropic",
                "Anthropic",
            ),
            (
                "claude",
                "anthropic/claude-sonnet-4-5",
                "backend:claude",
                "Claude",
            ),
            ("openai", "gpt_4o", "backend:openai", "OpenAI"),
            ("claude", "claude_3_5_sonnet", "backend:claude", "Claude"),
            ("antigravity", "claude-opus-4-6", "backend:antigravity", "Antigravity"),
            ("byteproxy", "a_short", "backend:byteproxy", "ByteProxy"),
            ("byteproxy", "123_abc", "backend:byteproxy", "ByteProxy"),
            ("byteproxy", "bad.ns_abc", "backend:byteproxy", "ByteProxy"),
            ("", "plain-model", "backend:unknown", "Unknown"),
        ];

        for (provider, model, expected_key, expected_label) in cases {
            let resolved = resolve_backend(provider, model, "", &empty);
            assert_eq!(resolved.key, expected_key, "{provider}/{model}");
            assert_eq!(resolved.label, expected_label, "{provider}/{model}");
        }
    }

    #[test]
    fn sql_backend_filter_matches_rust_resolver_with_exact_parity() {
        let db = Connection::open_in_memory().unwrap();
        db.execute(
            "CREATE TABLE usage_events (id INTEGER PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL)",
            [],
        )
        .unwrap();

        let rows = [
            ("byteproxy", "ark_gpt-6.2-sol"),
            ("byteproxy", "ark/gpt-6.2-astra"),
            ("byteproxy", "ark_4o"),
            ("byteproxy", "llmbox_gemini-4-neon"),
            ("byteproxy", "trae_deepseek-v4-flash"),
            ("byteproxy", "es1_orange_o46"),
            ("byteproxy", "ark_openai/gpt-5"),
            ("byteproxy", "deepseek-v4.1-flash"),
            ("byteproxy", "a_short"),
            ("byteproxy", "123_abc"),
            ("byteproxy", "bad.ns_abc"),
            ("byteproxy", "byteproxy_internal"),
            ("openrouter", "anthropic/claude-opus-4-6"),
            ("openrouter", "openai/gpt-5"),
            ("claude", "anthropic/claude-opus-4-6"),
            ("claude", "claude-sonnet-4-5"),
            ("claude", "claude_3_5_sonnet"),
            ("openai", "gpt_4o"),
            ("antigravity", "claude-opus-4-6"),
            ("", "plain-model"),
            ("unknown", "other-model"),
        ];

        for (idx, (provider, model)) in rows.iter().enumerate() {
            db.execute(
                "INSERT INTO usage_events (id, provider, model) VALUES (?1, ?2, ?3)",
                rusqlite::params![idx as i64 + 1, provider, model],
            )
            .unwrap();
        }

        let empty = HashMap::new();
        let mut expected_by_key: BTreeMap<String, Vec<i64>> = BTreeMap::new();
        for (idx, (provider, model)) in rows.iter().enumerate() {
            let key = resolve_backend(provider, model, "", &empty).key;
            expected_by_key.entry(key).or_default().push(idx as i64 + 1);
        }

        for (key, expected_ids) in expected_by_key {
            let spec = key.strip_prefix("backend:").unwrap();
            let mut clauses = Vec::new();
            let mut params = Vec::new();
            push_backend_sql_filter(spec, &mut clauses, &mut params);
            let sql = format!(
                "SELECT id FROM usage_events WHERE {} ORDER BY id ASC",
                clauses.join(" AND ")
            );
            let mut stmt = db.prepare(&sql).unwrap();
            let actual_ids = stmt
                .query_map(params_from_iter(params.iter()), |row| row.get::<_, i64>(0))
                .unwrap()
                .collect::<Result<Vec<_>, _>>()
                .unwrap();
            assert_eq!(actual_ids, expected_ids, "mismatch for key {key}");
        }
    }

    #[test]
    fn disambiguates_colliding_backend_labels_across_providers() {
        let mut entries = vec![
            (
                "backend:openai".to_string(),
                "OpenAI".to_string(),
                "openai".to_string(),
                None,
            ),
            (
                "backend:openrouter:openai".to_string(),
                "OpenAI".to_string(),
                "openrouter".to_string(),
                Some("openai".to_string()),
            ),
            (
                "backend:byteproxy:ark".to_string(),
                "Ark".to_string(),
                "byteproxy".to_string(),
                Some("ark".to_string()),
            ),
        ];
        disambiguate_labels(&mut entries);
        assert_eq!(entries[0].1, "OpenAI");
        assert_eq!(entries[1].1, "OpenAI · OpenRouter");
        assert_eq!(entries[2].1, "Ark");
    }
}
