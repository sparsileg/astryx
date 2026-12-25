// src-tauri/src/commands/asteroids.rs
// The asteroid orbits the asteroid check searches
// (Issue #531): downloaded from JPL's Small-Body Database, kept as one
// compact file in the data folder and handed to the frontend as raw bytes.
//
// The file, little-endian (src/js/asteroid-orbits.js reads it):
//   0  8 bytes  FILE_MAGIC
//   8  u32      number of asteroids, n
//  12  u32      length of the names, bytes
//  16  f64      the epoch most of the orbits have (JD, TT)
//  24  f64      when it was downloaded (ms since 1970, UTC)
//  32  f64 × n  each of: epoch, e, a, i, node, argperi, mean anomaly
//      f32 × n  each of: H, G
//      u32 × n  where each name ends
//      the names, one after the other, UTF-8

use crate::AstryxState;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::ipc::{Channel, Response};
use tauri::State;

const QUERY_URL: &str = "https://ssd-api.jpl.nasa.gov/sbdb_query.api";
const LOOKUP_URL: &str = "https://ssd-api.jpl.nasa.gov/sbdb.api";
const QUERY_FIELDS: &str = "pdes,name,epoch,e,a,i,om,w,ma,H,G";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const LOOKUP_TIMEOUT: Duration = Duration::from_secs(15);
/// The whole download: about 110 MB, which JPL sends at under 1 MB/s
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// More than JPL's whole database, so a runaway answer can't fill memory
const DOWNLOAD_LIMIT_BYTES: u64 = 512 * 1024 * 1024;
const READ_CHUNK_BYTES: usize = 256 * 1024;
const PROGRESS_STEP_BYTES: u64 = 1024 * 1024;

const FILE_NAME: &str = "asteroid-orbits.bin";
const FILE_MAGIC: &[u8; 8] = b"AXASTER1";
/// The slope parameter for an asteroid with none measured (the IAU's default)
const DEFAULT_G: f32 = 0.15;

/// The saved orbits, or nothing (no bytes) before the first download
#[tauri::command]
pub async fn get_asteroid_orbits(state: State<'_, Arc<AstryxState>>) -> Result<Response, String> {
    let path = state.data_dir.join(FILE_NAME);
    tauri::async_runtime::spawn_blocking(move || match std::fs::read(&path) {
        Ok(bytes) => Ok(Response::new(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Response::new(Vec::new())),
        Err(e) => Err(format!("{}: {e}", path.display())),
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Download the orbits of every asteroid brighter than an absolute
/// magnitude, replacing the saved ones once the new ones are complete.
/// Sends the bytes received so far as it goes.
#[tauri::command]
pub async fn download_asteroid_orbits(
    state: State<'_, Arc<AstryxState>>,
    max_h: f64,
    on_progress: Channel<u64>,
) -> Result<(), String> {
    let folder = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        download(&folder, max_h, |bytes| {
            // The page may have gone; the download carries on without it
            let _ = on_progress.send(bytes);
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The epoch (JD, TT) JPL's orbits have now, from one asteroid's, which says
/// whether a new download would bring newer ones
#[tauri::command]
pub async fn fetch_asteroid_epoch() -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let text = ureq::get(LOOKUP_URL)
            .config()
            .timeout_global(Some(LOOKUP_TIMEOUT))
            .build()
            .query("sstr", "1") // Ceres
            .call()
            .map_err(|e| e.to_string())?
            .body_mut()
            .read_to_string()
            .map_err(|e| e.to_string())?;
        parse_epoch(&text)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Download ──────────────────────────────────────────────────────────────────

fn download(folder: &Path, max_h: f64, mut progress: impl FnMut(u64)) -> Result<(), String> {
    let mut response = ureq::get(QUERY_URL)
        .config()
        .timeout_connect(Some(CONNECT_TIMEOUT))
        .timeout_global(Some(DOWNLOAD_TIMEOUT))
        .build()
        .query("fields", QUERY_FIELDS)
        .query("sb-kind", "a")
        .query("full-prec", "true") // rounded elements are arcminutes off
        .query("sb-cdata", magnitude_filter(max_h))
        .call()
        .map_err(|e| e.to_string())?;
    let mut reader = response
        .body_mut()
        .with_config()
        .limit(DOWNLOAD_LIMIT_BYTES)
        .reader();

    let mut json = Vec::new();
    let mut chunk = vec![0; READ_CHUNK_BYTES];
    let mut reported = 0;
    loop {
        let n = reader.read(&mut chunk).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        json.extend_from_slice(&chunk[..n]);
        let received = json.len() as u64;
        if received - reported >= PROGRESS_STEP_BYTES {
            reported = received;
            progress(received);
        }
    }

    let asteroids = parse_query(&json)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?;
    let bytes = encode(&asteroids, now.as_millis() as f64)?;
    // Written beside it and renamed, so a failure keeps the saved file
    let part = folder.join(format!("{FILE_NAME}.part"));
    std::fs::write(&part, bytes)
        .and_then(|()| std::fs::rename(&part, folder.join(FILE_NAME)))
        .map_err(|e| {
            let _ = std::fs::remove_file(&part);
            format!("{}: {e}", part.display())
        })
}

fn magnitude_filter(max_h: f64) -> String {
    serde_json::json!({ "AND": [format!("H|LT|{max_h}")] }).to_string()
}

// ── JPL's answers ─────────────────────────────────────────────────────────────

#[derive(Debug, PartialEq)]
struct Asteroid {
    name: String,
    /// epoch (JD, TT), e, a (AU), i, node, argperi, mean anomaly (degrees)
    elements: [f64; 7],
    h: f32,
    g: f32,
}

/// One row of the query's answer, in QUERY_FIELDS' order: every value is a
/// string or null. None for an orbit the check can't use: a missing value, or
/// one that isn't an ellipse.
#[derive(Deserialize)]
#[serde(from = "[Option<String>; 11]")]
struct Row(Option<Asteroid>);

impl From<[Option<String>; 11]> for Row {
    fn from(row: [Option<String>; 11]) -> Self {
        Row(asteroid(row))
    }
}

fn asteroid(row: [Option<String>; 11]) -> Option<Asteroid> {
    let number = |i: usize| -> Option<f64> {
        let value: f64 = row[i].as_deref()?.parse().ok()?;
        value.is_finite().then_some(value)
    };
    let mut elements = [0.0; 7];
    for (k, element) in elements.iter_mut().enumerate() {
        *element = number(k + 2)?;
    }
    let [_, e, a, ..] = elements;
    if !(0.0..1.0).contains(&e) || a <= 0.0 {
        return None;
    }
    let h = number(9)? as f32;
    let g = number(10).map_or(DEFAULT_G, |g| g as f32);
    let [designation, name, ..] = row;
    let designation = designation?;
    Some(Asteroid {
        name: match name {
            Some(name) => format!("{designation} {name}"),
            None => designation,
        },
        elements,
        h,
        g,
    })
}

fn parse_query(json: &[u8]) -> Result<Vec<Asteroid>, String> {
    #[derive(Deserialize)]
    struct Answer {
        fields: Vec<String>,
        data: Vec<Row>,
        count: usize,
    }
    let answer: Answer =
        serde_json::from_slice(json).map_err(|e| format!("JPL's answer can't be read: {e}"))?;
    if !answer.fields.iter().eq(QUERY_FIELDS.split(',')) {
        return Err("JPL's answer has other fields than asked for".to_string());
    }
    if answer.data.len() != answer.count {
        return Err(format!(
            "JPL sent {} of {} asteroids",
            answer.data.len(),
            answer.count
        ));
    }
    let asteroids: Vec<Asteroid> = answer.data.into_iter().filter_map(|row| row.0).collect();
    if asteroids.is_empty() {
        return Err("JPL's answer has no asteroids".to_string());
    }
    Ok(asteroids)
}

fn parse_epoch(json: &str) -> Result<f64, String> {
    let answer: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    answer["orbit"]["epoch"]
        .as_str()
        .and_then(|epoch| epoch.parse().ok())
        .ok_or_else(|| "JPL's answer has no epoch".to_string())
}

// ── The file ──────────────────────────────────────────────────────────────────

fn encode(asteroids: &[Asteroid], downloaded_ms: f64) -> Result<Vec<u8>, String> {
    let too_long = |_| "Too many asteroids for the file".to_string();
    let count = u32::try_from(asteroids.len()).map_err(too_long)?;
    let names: String = asteroids.iter().map(|a| a.name.as_str()).collect();
    let names_length = u32::try_from(names.len()).map_err(too_long)?;

    let mut bytes = Vec::with_capacity(32 + asteroids.len() * 68 + names.len());
    bytes.extend_from_slice(FILE_MAGIC);
    bytes.extend_from_slice(&count.to_le_bytes());
    bytes.extend_from_slice(&names_length.to_le_bytes());
    bytes.extend_from_slice(&most_common_epoch(asteroids).to_le_bytes());
    bytes.extend_from_slice(&downloaded_ms.to_le_bytes());
    for k in 0..7 {
        for asteroid in asteroids {
            bytes.extend_from_slice(&asteroid.elements[k].to_le_bytes());
        }
    }
    for asteroid in asteroids {
        bytes.extend_from_slice(&asteroid.h.to_le_bytes());
    }
    for asteroid in asteroids {
        bytes.extend_from_slice(&asteroid.g.to_le_bytes());
    }
    let mut end = 0;
    for asteroid in asteroids {
        end += asteroid.name.len() as u32; // within names_length, checked above
        bytes.extend_from_slice(&end.to_le_bytes());
    }
    bytes.extend_from_slice(names.as_bytes());
    Ok(bytes)
}

/// Nearly every orbit has the current standard epoch; a few thousand lost or
/// little-observed asteroids keep old ones
fn most_common_epoch(asteroids: &[Asteroid]) -> f64 {
    let mut counts: HashMap<u64, usize> = HashMap::new();
    for asteroid in asteroids {
        *counts.entry(asteroid.elements[0].to_bits()).or_default() += 1;
    }
    counts
        .into_iter()
        .max_by_key(|&(bits, count)| (count, bits))
        .map_or(0.0, |(bits, _)| f64::from_bits(bits))
}

// ----------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// As JPL sends it: Ceres, one with no G, a hyperbolic one, one with no H
    const ANSWER: &str = r#"{"signature":{"version":"1.0"},
        "fields":["pdes","name","epoch","e","a","i","om","w","ma","H","G"],
        "data":[
            ["1","Ceres","2461200.5",".0797","2.7655","10.588","80.249","73.294","274.42","3.34","0.12"],
            ["2019 AB",null,"2461000.5",".5","1.5","1","2","3","4","17.25",null],
            ["2020 XY",null,"2461200.5","1.2","-3","1","2","3","4","16",null],
            ["5","Astraea","2461200.5",".19","2.58","5.4","141","359","181",null,null],
            ["4","Vesta","2461200.5",".0902","2.3614","7.144","103.70","151.47","81.19","3.25","0.32"]
        ],"count":5}"#;

    #[test]
    fn the_answer_gives_usable_orbits_with_names_and_a_default_slope() {
        let asteroids = parse_query(ANSWER.as_bytes()).unwrap();
        let names: Vec<&str> = asteroids.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["1 Ceres", "2019 AB", "4 Vesta"]);
        assert_eq!(
            asteroids[0].elements,
            [2461200.5, 0.0797, 2.7655, 10.588, 80.249, 73.294, 274.42]
        );
        assert_eq!((asteroids[0].h, asteroids[0].g), (3.34, 0.12));
        assert_eq!((asteroids[1].h, asteroids[1].g), (17.25, DEFAULT_G));
    }

    #[test]
    fn a_short_or_different_answer_is_refused() {
        let short = ANSWER.replace(r#""count":5"#, r#""count":6"#);
        assert_eq!(
            parse_query(short.as_bytes()).unwrap_err(),
            "JPL sent 5 of 6 asteroids"
        );
        let swapped = ANSWER.replace(r#""H","G"]"#, r#""G","H"]"#);
        assert!(parse_query(swapped.as_bytes()).is_err());
        assert!(parse_query(&ANSWER.as_bytes()[..200]).is_err());
    }

    #[test]
    fn the_file_holds_the_header_the_columns_and_the_names() {
        let asteroids = parse_query(ANSWER.as_bytes()).unwrap();
        let bytes = encode(&asteroids, 1234.0).unwrap();
        let u32_at = |at: usize| u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap());
        let f64_at = |at: usize| f64::from_le_bytes(bytes[at..at + 8].try_into().unwrap());
        let n = 3;
        assert_eq!(&bytes[..8], FILE_MAGIC);
        assert_eq!((u32_at(8), u32_at(12)), (3, 21));
        assert_eq!((f64_at(16), f64_at(24)), (2461200.5, 1234.0));
        assert_eq!(f64_at(32 + 8), 2461000.5, "the second one's epoch");
        assert_eq!(f64_at(32 + 8 * n * 6), 274.42, "Ceres's mean anomaly");
        let ends = 32 + 8 * n * 7 + 4 * n * 2;
        assert_eq!(
            [u32_at(ends), u32_at(ends + 4), u32_at(ends + 8)],
            [7, 14, 21]
        );
        assert_eq!(&bytes[ends + 4 * n..], b"1 Ceres2019 AB4 Vesta");
    }

    #[test]
    fn the_epoch_is_read_from_a_lookup() {
        assert_eq!(
            parse_epoch(r#"{"orbit":{"epoch":"2461200.5"}}"#),
            Ok(2461200.5)
        );
        assert!(parse_epoch(r#"{"message":"not found"}"#).is_err());
    }

    #[test]
    fn the_magnitude_filter_is_jpls_constraint() {
        assert_eq!(magnitude_filter(17.5), r#"{"AND":["H|LT|17.5"]}"#);
    }

    /// The real download, a few minutes: cargo test -- --ignored downloads
    #[test]
    #[ignore = "downloads over 100 MB from JPL"]
    fn downloads_the_orbits() {
        let folder = std::env::temp_dir().join("astryx-asteroid-orbits");
        std::fs::create_dir_all(&folder).unwrap();
        let mut last = 0;
        download(&folder, 17.5, |bytes| last = bytes).unwrap();
        let bytes = std::fs::read(folder.join(FILE_NAME)).unwrap();
        assert!(last > 50_000_000 && bytes.len() > 30_000_000);
    }
}
