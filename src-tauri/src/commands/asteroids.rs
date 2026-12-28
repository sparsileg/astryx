// src-tauri/src/commands/asteroids.rs
// The asteroid orbits the asteroid check searches
// (Issue #531): downloaded from JPL's Small-Body Database, kept as one
// compact file in the data folder and handed to the frontend as raw bytes.
// For a night too far from those orbits' epoch, JPL is asked instead: which
// asteroids were in the field, and each one's orbit that night (Issue #549).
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
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::ipc::{Channel, Response};
use tauri::State;

const QUERY_URL: &str = "https://ssd-api.jpl.nasa.gov/sbdb_query.api";
const LOOKUP_URL: &str = "https://ssd-api.jpl.nasa.gov/sbdb.api";
const IDENTIFY_URL: &str = "https://ssd-api.jpl.nasa.gov/sb_ident.api";
const HORIZONS_URL: &str = "https://ssd.jpl.nasa.gov/api/horizons.api";
const QUERY_FIELDS: &str = "pdes,name,epoch,e,a,i,om,w,ma,H,G";
const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);
const LOOKUP_TIMEOUT: Duration = Duration::from_secs(15);
/// JPL works through its whole database: 20 to 70 seconds, more for older nights
const IDENTIFY_TIMEOUT: Duration = Duration::from_secs(3 * 60);
const ELEMENTS_TIMEOUT: Duration = Duration::from_secs(30);
/// Horizons turns a request away now and then when it's busy
const ELEMENTS_ATTEMPTS: u32 = 3;
const ELEMENTS_RETRY_DELAY: Duration = Duration::from_secs(2);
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

/// A circle's bounding box on the sky, at a moment
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkyBox {
    /// UTC, as YYYY-MM-DD_hh:mm:ss
    time: String,
    ra_hours: f64,
    dec_deg: f64,
    /// In degrees of right ascension, not of sky
    half_ra_deg: f64,
    half_dec_deg: f64,
    max_magnitude: f64,
}

/// The asteroids JPL finds in a box, seen from the Earth's center (Issue #549)
#[tauri::command]
pub async fn identify_asteroids(sky_box: SkyBox) -> Result<Vec<Identified>, String> {
    tauri::async_runtime::spawn_blocking(move || identify(&sky_box))
        .await
        .map_err(|e| e.to_string())?
}

/// An asteroid's orbit on one date (JD, TT), by its number or its
/// provisional designation (Issue #549)
#[tauri::command]
pub async fn fetch_asteroid_elements(
    number: Option<String>,
    designation: String,
    jd: f64,
) -> Result<NightOrbit, String> {
    let target = horizons_target(number.as_deref(), &designation);
    tauri::async_runtime::spawn_blocking(move || {
        let mut attempt = 1;
        loop {
            match night_orbit(&target, jd) {
                Err(e) if attempt < ELEMENTS_ATTEMPTS => {
                    eprintln!("Horizons, {target}: {e}; asking again");
                    attempt += 1;
                    std::thread::sleep(ELEMENTS_RETRY_DELAY);
                }
                answer => return answer,
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ── Asking JPL about one night (Issue #549) ───────────────────────────────────

fn identify(sky_box: &SkyBox) -> Result<Vec<Identified>, String> {
    let text = ureq::get(IDENTIFY_URL)
        .config()
        .timeout_connect(Some(CONNECT_TIMEOUT))
        .timeout_global(Some(IDENTIFY_TIMEOUT))
        .build()
        .query("sb-kind", "a")
        .query("two-pass", "true") // with the planets' pull up to that night
        .query("suppress-first-pass", "true")
        .query("mag-required", "true")
        .query("req-elem", "false")
        .query("mpc-code", "500") // the Earth's center
        .query("obs-time", &sky_box.time)
        .query("vmag-lim", format!("{:.2}", sky_box.max_magnitude))
        .query("fov-ra-center", ra_text(sky_box.ra_hours))
        .query("fov-ra-hwidth", format!("{:.4}", sky_box.half_ra_deg))
        .query("fov-dec-center", dec_text(sky_box.dec_deg))
        .query("fov-dec-hwidth", format!("{:.4}", sky_box.half_dec_deg))
        .call()
        .map_err(|e| e.to_string())?
        .body_mut()
        .read_to_string()
        .map_err(|e| e.to_string())?;
    parse_identified(&text)
}

fn night_orbit(target: &str, jd: f64) -> Result<NightOrbit, String> {
    let text = ureq::get(HORIZONS_URL)
        .config()
        .timeout_global(Some(ELEMENTS_TIMEOUT))
        .build()
        .query("format", "json")
        .query("COMMAND", format!("'{target}'"))
        .query("OBJ_DATA", "YES")
        .query("MAKE_EPHEM", "YES")
        .query("EPHEM_TYPE", "ELEMENTS")
        .query("CENTER", "'500@10'") // the Sun
        .query("REF_PLANE", "ECLIPTIC")
        .query("REF_SYSTEM", "ICRF")
        .query("OUT_UNITS", "AU-D")
        .query("TLIST", format!("'{jd:.6}'"))
        .query("TLIST_TYPE", "JD")
        .query("CSV_FORMAT", "YES")
        .call()
        .map_err(|e| e.to_string())?
        .body_mut()
        .read_to_string()
        .map_err(|e| e.to_string())?;
    parse_horizons(&text)
}

/// Horizons' way to name one asteroid: "433;" or "DES=2019 AB;"
fn horizons_target(number: Option<&str>, designation: &str) -> String {
    match number {
        Some(number) => format!("{number};"),
        None => format!("DES={designation};"),
    }
}

/// Right ascension as JPL takes it, hh-mm-ss.ss
fn ra_text(hours: f64) -> String {
    let hundredths = (hours * 360_000.0).round() as u64 % (24 * 360_000);
    let (minutes, seconds) = (hundredths / 6000, hundredths % 6000);
    format!(
        "{:02}-{:02}-{:02}.{:02}",
        minutes / 60,
        minutes % 60,
        seconds / 100,
        seconds % 100
    )
}

/// Declination as JPL takes it, dd-mm-ss.s, with M before a southern one
fn dec_text(degrees: f64) -> String {
    let tenths = (degrees.abs() * 36_000.0).round() as u64;
    let (minutes, seconds) = (tenths / 600, tenths % 600);
    format!(
        "{}{:02}-{:02}-{:02}.{}",
        if degrees < 0.0 { "M" } else { "" },
        minutes / 60,
        minutes % 60,
        seconds / 10,
        seconds % 10
    )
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

/// An asteroid JPL found in a field
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Identified {
    /// As in the saved file: "4 Vesta", "18655" or "2019 AB"
    name: String,
    ra_hours: f64,
    dec_deg: f64,
    arcsec_per_hour: f64,
}

fn parse_identified(json: &str) -> Result<Vec<Identified>, String> {
    #[derive(Deserialize)]
    struct Answer {
        warning: Option<String>,
        #[serde(default)]
        fields_second: Vec<String>,
        n_second_pass: Option<usize>,
        data_second_pass: Option<Vec<Vec<String>>>,
    }
    let answer: Answer =
        serde_json::from_str(json).map_err(|e| format!("JPL's answer can't be read: {e}"))?;
    let Some(rows) = answer.data_second_pass else {
        return match answer.warning.as_deref() {
            Some("no matching records") => Ok(Vec::new()),
            other => Err(other.unwrap_or("JPL's answer has no asteroids").to_string()),
        };
    };
    if answer.n_second_pass != Some(rows.len()) {
        return Err(format!("JPL sent {} asteroids, not all", rows.len()));
    }
    let column = |start: &str| {
        answer
            .fields_second
            .iter()
            .position(|field| field.starts_with(start))
            .ok_or_else(|| format!("JPL's answer has no {start}"))
    };
    let (name, ra, dec) = (
        column("Object name")?,
        column("Astrometric RA")?,
        column("Astrometric Dec")?,
    );
    let (ra_rate, dec_rate) = (column("RA rate")?, column("Dec rate")?);
    rows.iter()
        .map(|row| {
            let cell = |i: usize| row.get(i).map(String::as_str);
            let rate = |i: usize| cell(i)?.trim().parse::<f64>().ok();
            Some(Identified {
                name: saved_name(cell(name)?),
                ra_hours: sexagesimal(cell(ra)?)?,
                dec_deg: sexagesimal(cell(dec)?)?,
                arcsec_per_hour: rate(ra_rate)?.hypot(rate(dec_rate)?),
            })
        })
        .collect::<Option<_>>()
        .ok_or_else(|| "JPL's answer can't be read".to_string())
}

/// "4 Vesta (A807 FA)" and "18655 (1998 FS26)" without their provisional
/// designation; "(2019 AB)", which has nothing else, without its brackets
fn saved_name(name: &str) -> String {
    let name = name.trim();
    match name.split_once('(') {
        Some(("", designation)) => designation.trim_end_matches(')'),
        Some((name, _)) => name.trim_end(),
        None => name,
    }
    .to_string()
}

/// "05:40:17.50" or "-03 47'26.5\"" as hours or degrees
fn sexagesimal(text: &str) -> Option<f64> {
    let text = text.trim();
    let parts: Vec<f64> = text
        .trim_start_matches(['+', '-'])
        .split([':', ' ', '\'', '"'])
        .filter(|part| !part.is_empty())
        .map(|part| part.parse().ok())
        .collect::<Option<_>>()?;
    let [whole, minutes, seconds] = parts[..] else {
        return None;
    };
    let value = whole + minutes / 60.0 + seconds / 3600.0;
    Some(if text.starts_with('-') { -value } else { value })
}

/// An asteroid's orbit on one night: degrees, AU, and H and G
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NightOrbit {
    epoch: f64,
    e: f64,
    a: f64,
    i: f64,
    node: f64,
    argperi: f64,
    mean_anomaly: f64,
    #[serde(rename = "H")]
    h: f64,
    #[serde(rename = "G")]
    g: f64,
    /// When it was seen (JD), if that was for days only: its orbit is poor
    briefly_seen: Option<f64>,
}

fn parse_horizons(json: &str) -> Result<NightOrbit, String> {
    #[derive(Deserialize)]
    struct Answer {
        error: Option<String>,
        #[serde(default)]
        result: String,
    }
    let answer: Answer =
        serde_json::from_str(json).map_err(|e| format!("Horizons' answer can't be read: {e}"))?;
    if let Some(error) = answer.error {
        return Err(error);
    }
    let (before, rest) = answer
        .result
        .split_once("$$SOE")
        .ok_or("Horizons' answer has no orbit")?;
    let titles = before
        .lines()
        .rev()
        .find(|line| line.trim_start().starts_with("JDTDB"))
        .ok_or("Horizons' answer has no column names")?;
    let row = rest.trim_start().lines().next().unwrap_or_default();
    let element = |title: &str| {
        titles
            .split(',')
            .position(|t| t.trim() == title)
            .and_then(|k| row.split(',').nth(k)?.trim().parse::<f64>().ok())
            .ok_or_else(|| format!("Horizons' answer has no {title}"))
    };
    let e = element("EC")?;
    if !(0.0..1.0).contains(&e) {
        return Err("Horizons' orbit isn't an ellipse".to_string());
    }
    // "# obs: 9130 (1893-2021)", or "# obs: 3 (34 days)", whose EPOCH is then
    // near when it was seen
    let briefly = before
        .split_once("# obs:")
        .and_then(|(_, rest)| rest.lines().next())
        .is_some_and(|observed| !observed.contains('-'));
    Ok(NightOrbit {
        epoch: element("JDTDB")?,
        e,
        a: element("A")?,
        i: element("IN")?,
        node: element("OM")?,
        argperi: element("W")?,
        mean_anomaly: element("MA")?,
        h: labelled(before, " H=").ok_or("Horizons' answer has no H")?,
        g: labelled(before, " G=").unwrap_or(DEFAULT_G.into()),
        briefly_seen: briefly.then(|| labelled(before, " EPOCH=")).flatten(),
    })
}

/// The number after a label in Horizons' text
fn labelled(text: &str, label: &str) -> Option<f64> {
    let (_, rest) = text.split_once(label)?;
    rest.split_whitespace().next()?.parse().ok()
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

    /// As JPL sends it, with the summary left out
    const IDENTIFIED: &str = r#"{"fields_second":["Object name","Astrometric RA (hh:mm:ss)",
        "Astrometric Dec (dd mm'ss\")","Dist. from center Norm (\")","Visual magnitude (V)",
        "RA rate (\"/h)","Dec rate (\"/h)"],"n_second_pass":4,"data_second_pass":[
        ["18655 (1998 FS26)","05:40:17.50","+03 47'26.5\"","6442.","18.1","-3.0E+01","4.0E+01"],
        ["20594 Pemartin (1999 RP183)","05:38:26.08","-00 30'00.0\"","4588.","18.6","-2.987E+01","-8.450E-02"],
        ["(2007 XL19)","05:38:26.08","+04 03'20.4\"","4588.","18.6","-2.987E+01","-8.450E-02"],
        ["4 Vesta","05:38:26.08","+04 03'20.4\"","4588.","7.6","-2.987E+01","-8.450E-02"]]}"#;

    #[test]
    fn the_asteroids_in_a_field_have_the_saved_files_names() {
        let found = parse_identified(IDENTIFIED).unwrap();
        let names: Vec<&str> = found.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, ["18655", "20594 Pemartin", "2007 XL19", "4 Vesta"]);
        assert!((found[0].ra_hours - 5.671528).abs() < 1e-6);
        assert!((found[0].dec_deg - 3.790694).abs() < 1e-6);
        assert_eq!(found[1].dec_deg, -0.5, "just south of the equator");
        assert_eq!(found[0].arcsec_per_hour, 50.0);
    }

    #[test]
    fn an_empty_field_is_an_answer_and_a_short_one_is_not() {
        let none = r#"{"warning":"no matching records","observer":{}}"#;
        assert_eq!(parse_identified(none), Ok(Vec::new()));
        assert!(parse_identified(r#"{"observer":{}}"#).is_err());
        assert!(parse_identified(&IDENTIFIED.replace(":4,", ":5,")).is_err());
        assert!(parse_identified(&IDENTIFIED.replace("RA rate", "Rate")).is_err());
    }

    #[test]
    fn a_fields_center_is_written_as_jpl_takes_it() {
        assert_eq!(ra_text(5.583333333), "05-35-00.00");
        assert_eq!(ra_text(23.9999999999), "00-00-00.00");
        assert_eq!(dec_text(-0.5), "M00-30-00.0");
        assert_eq!(dec_text(22.99999999), "23-00-00.0");
        assert_eq!(horizons_target(Some("433"), "433 Eros"), "433;");
        assert_eq!(horizons_target(None, "2019 AB"), "DES=2019 AB;");
    }

    /// As Horizons sends it, with most lines left out
    const HORIZONS: &str = r"JPL/HORIZONS   433 Eros (A898 PA)   2026-Dec-27 15:55:23
Rec #:     433 (+COV) Soln.date: 2021-May-24_17:55:05   # obs: 9130 (1893-2021)
  EPOCH=  2453311.5 ! 2004-Nov-02.00 (TDB)         Residual RMS= .3494
   GM= .0004463            RAD= 8.42               ROTPER= 5.27
   H= 10.4                 G= .460                 B-V= .921
            JDTDB,            Calendar Date (TDB),       EC,     QR,      IN,       OM,       W,         Tp,     N,      MA,      TA,      A,     AD,    PR,
*****
$$SOE
2460293.625000000, A.D. 2023-Dec-15 03:00:00.0000,  2.2276E-01,  1.1333E+00,  1.0827E+01,  3.0428E+02,  1.7889E+02,  2.4604E+06,  5.5973E-01,  2.7490E+02,  2.4969E+02,  1.4581E+00,  1.7830E+00,  6.4316E+02,
$$EOE";

    fn horizons(result: &str) -> Result<NightOrbit, String> {
        parse_horizons(&serde_json::json!({ "result": result }).to_string())
    }

    #[test]
    fn horizons_gives_a_nights_orbit_with_its_magnitudes() {
        let eros = NightOrbit {
            epoch: 2460293.625,
            e: 0.22276,
            a: 1.4581,
            i: 10.827,
            node: 304.28,
            argperi: 178.89,
            mean_anomaly: 274.9,
            h: 10.4,
            g: 0.46,
            briefly_seen: None,
        };
        assert_eq!(horizons(HORIZONS), Ok(eros));
        // One seen for days only, long ago, with no G
        let brief = HORIZONS
            .replace("(1893-2021)", "(34 days)")
            .replace("G= .460", "G= n.a.");
        let orbit = horizons(&brief).unwrap();
        assert_eq!(orbit.briefly_seen, Some(2453311.5));
        assert_eq!(orbit.g, f64::from(DEFAULT_G));
    }

    #[test]
    fn horizons_refusals_are_errors() {
        assert!(horizons("No matches found.").is_err());
        assert!(horizons(&HORIZONS.replace("2.2276E-01", "1.2276E+00")).is_err());
        assert_eq!(parse_horizons(r#"{"error":"busy"}"#).unwrap_err(), "busy");
        assert!(parse_horizons("<html>").is_err());
    }

    /// The real requests, about a minute: cargo test -- --ignored asks_jpl
    #[test]
    #[ignore = "asks JPL"]
    fn asks_jpl_about_a_night() {
        let found = identify(&SkyBox {
            time: "2023-12-15_03:00:00".to_string(),
            ra_hours: 5.583333,
            dec_deg: 5.0,
            half_ra_deg: 1.5,
            half_dec_deg: 1.5,
            max_magnitude: 18.7,
        })
        .unwrap();
        assert!(found.iter().any(|a| a.name == "18655"), "{found:?}");
        let orbit = night_orbit("18655;", 2460293.6258).unwrap();
        assert!((orbit.a - 2.72).abs() < 0.02, "{orbit:?}");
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
