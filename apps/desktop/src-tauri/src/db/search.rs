use std::collections::HashMap;

use super::models::SearchResultRecord;

pub const RRF_K: f64 = 60.0;

#[derive(Debug, Clone, PartialEq)]
pub struct FtsCandidate {
    pub bookmark_id: String,
    pub bm25_score: f64,
    pub snippet: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SemanticCandidate {
    pub bookmark_id: String,
    pub similarity: f64,
}

/// Converts arbitrary user search text into a syntax-safe FTS5 prefix query.
/// Returns an empty string if no searchable alphanumeric tokens exist.
pub fn sanitize_fts5_query(raw: &str) -> String {
    raw.split(|c: char| !c.is_alphanumeric() && c != '_')
        .map(|token| token.trim_start_matches('@').trim())
        .filter(|token| !token.is_empty())
        .map(|token| format!("\"{}\"*", token.replace('"', "")))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Encodes a slice of `f32` embedding components as little-endian bytes for SQLite BLOB storage.
pub fn encode_f32_vec(values: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(values.len() * 4);
    for &value in values {
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

/// Decodes little-endian SQLite BLOB bytes back into `f32` components.
/// Returns `None` if the byte slice is not 4-byte aligned.
pub fn decode_f32_vec(bytes: &[u8]) -> Option<Vec<f32>> {
    if !bytes.len().is_multiple_of(4) {
        return None;
    }
    let mut values = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.chunks_exact(4) {
        values.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Some(values)
}

/// Computes cosine similarity in `[-1.0, 1.0]`, returning `0.0` on empty,
/// mismatched-dimension, or zero-norm vectors.
pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f64 {
    if a.is_empty() || a.len() != b.len() {
        return 0.0;
    }

    let mut dot = 0.0_f64;
    let mut norm_a = 0.0_f64;
    let mut norm_b = 0.0_f64;

    for (&x, &y) in a.iter().zip(b.iter()) {
        let xf = f64::from(x);
        let yf = f64::from(y);
        dot += xf * yf;
        norm_a += xf * xf;
        norm_b += yf * yf;
    }

    let denom = norm_a.sqrt() * norm_b.sqrt();
    if denom == 0.0 || !denom.is_finite() {
        0.0
    } else {
        (dot / denom).clamp(-1.0, 1.0)
    }
}

/// Merges lexical FTS5 candidates and dense vector semantic candidates via Reciprocal Rank Fusion.
pub fn rrf_fuse(
    fts: &[FtsCandidate],
    semantic: &[SemanticCandidate],
    limit: usize,
    offset: usize,
) -> Vec<SearchResultRecord> {
    struct Accumulator {
        score: f64,
        has_fts: bool,
        has_semantic: bool,
        snippet: Option<String>,
    }

    let mut map: HashMap<String, Accumulator> = HashMap::new();

    for (idx, candidate) in fts.iter().enumerate() {
        let rrf = 1.0 / (RRF_K + (idx + 1) as f64);
        let entry = map.entry(candidate.bookmark_id.clone()).or_insert(Accumulator {
            score: 0.0,
            has_fts: false,
            has_semantic: false,
            snippet: None,
        });
        entry.score += rrf;
        entry.has_fts = true;
        if entry.snippet.is_none() {
            entry.snippet = candidate.snippet.clone();
        }
    }

    for (idx, candidate) in semantic.iter().enumerate() {
        let rrf = 1.0 / (RRF_K + (idx + 1) as f64);
        let entry = map.entry(candidate.bookmark_id.clone()).or_insert(Accumulator {
            score: 0.0,
            has_fts: false,
            has_semantic: false,
            snippet: None,
        });
        entry.score += rrf;
        entry.has_semantic = true;
    }

    let mut fused: Vec<SearchResultRecord> = map
        .into_iter()
        .map(|(bookmark_id, acc)| {
            let matched_by = match (acc.has_fts, acc.has_semantic) {
                (true, true) => "hybrid",
                (true, false) => "fts",
                (false, true) => "semantic",
                (false, false) => "fts",
            }
            .to_string();

            SearchResultRecord {
                bookmark_id,
                score: acc.score,
                matched_by,
                snippet: acc.snippet,
            }
        })
        .collect();

    fused.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.bookmark_id.cmp(&b.bookmark_id))
    });

    if offset >= fused.len() {
        return Vec::new();
    }

    fused.into_iter().skip(offset).take(limit).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_fts5_query_handles_special_chars_and_handles() {
        assert_eq!(sanitize_fts5_query("   "), "");
        assert_eq!(sanitize_fts5_query("@xt3jas C++"), "\"xt3jas\"* \"C\"*");
        assert_eq!(
            sanitize_fts5_query("\"unmatched quote: foo-bar"),
            "\"unmatched\"* \"quote\"* \"foo\"* \"bar\"*"
        );
    }

    #[test]
    fn f32_blob_encoding_and_cosine_similarity() {
        let vec = vec![0.6_f32, 0.8_f32, 0.0_f32];
        let encoded = encode_f32_vec(&vec);
        assert_eq!(encoded.len(), 12);
        let decoded = decode_f32_vec(&encoded).unwrap();
        assert_eq!(decoded, vec);
        assert_eq!(decode_f32_vec(&[1, 2, 3]), None);

        assert!((cosine_similarity(&[1.0, 0.0], &[1.0, 0.0]) - 1.0).abs() < 1e-6);
        assert!((cosine_similarity(&[1.0, 0.0], &[0.0, 1.0]) - 0.0).abs() < 1e-6);
        assert_eq!(cosine_similarity(&[], &[]), 0.0);
        assert_eq!(cosine_similarity(&[1.0, 0.0], &[1.0]), 0.0);
        assert_eq!(cosine_similarity(&[0.0, 0.0], &[1.0, 0.0]), 0.0);
    }

    #[test]
    fn rrf_fuse_ranks_overlap_highest_and_tags_sources() {
        let fts = vec![
            FtsCandidate {
                bookmark_id: "b-fts-only".to_string(),
                bm25_score: -5.0,
                snippet: Some("fts <mark>match</mark>".to_string()),
            },
            FtsCandidate {
                bookmark_id: "b-both".to_string(),
                bm25_score: -4.0,
                snippet: Some("both <mark>match</mark>".to_string()),
            },
        ];
        let semantic = vec![
            SemanticCandidate {
                bookmark_id: "b-sem-only".to_string(),
                similarity: 0.95,
            },
            SemanticCandidate {
                bookmark_id: "b-both".to_string(),
                similarity: 0.91,
            },
        ];

        let results = rrf_fuse(&fts, &semantic, 10, 0);
        assert_eq!(results.len(), 3);
        assert_eq!(results[0].bookmark_id, "b-both");
        assert_eq!(results[0].matched_by, "hybrid");
        assert_eq!(results[0].snippet.as_deref(), Some("both <mark>match</mark>"));

        let fts_only = results.iter().find(|r| r.bookmark_id == "b-fts-only").unwrap();
        assert_eq!(fts_only.matched_by, "fts");

        let sem_only = results.iter().find(|r| r.bookmark_id == "b-sem-only").unwrap();
        assert_eq!(sem_only.matched_by, "semantic");
    }
}
