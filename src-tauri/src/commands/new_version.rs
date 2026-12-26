// src-tauri/src/commands/new_version.rs
// ? → Check for a New Version (Issue #535): asks GitHub for the latest
// published release and compares it with this one. Downloads nothing.

use serde::{Deserialize, Serialize};
use std::time::Duration;

/// GitHub's answer about the latest published release; drafts and
/// prereleases are left out of it
const LATEST_URL: &str = "https://api.github.com/repos/sparsileg/astryx/releases/latest";
/// The page a newer version is downloaded from
const DOWNLOADS_URL: &str = "https://github.com/sparsileg/astryx/releases/latest";
const TIMEOUT: Duration = Duration::from_secs(15);

const UNREADABLE: &str = "GitHub's answer could not be read. Try again later.";

#[derive(Debug, PartialEq, Serialize)]
pub struct VersionCheck {
    /// This version
    current: String,
    /// The version to download; none when this one is the latest
    newer: Option<String>,
    /// Where to download it
    downloads: &'static str,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
}

#[tauri::command]
pub async fn check_new_version(app: tauri::AppHandle) -> Result<VersionCheck, String> {
    let current = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || check(&fetch()?, &current))
        .await
        .map_err(|e| e.to_string())?
}

fn fetch() -> Result<String, String> {
    ureq::get(LATEST_URL)
        .config()
        .timeout_global(Some(TIMEOUT))
        .build()
        .call()
        .and_then(|mut response| response.body_mut().read_to_string())
        .map_err(|e| failure(&e))
}

fn failure(error: &ureq::Error) -> String {
    log::warn!("Asking GitHub for the latest version failed: {error}");
    match error {
        ureq::Error::StatusCode(status) => {
            format!("GitHub could not answer just now (error {status}). Try again later.")
        }
        _ => "Astryx could not reach GitHub. Check your internet connection and try again.".into(),
    }
}

/// Compare this version with the release in GitHub's reply
fn check(reply: &str, current: &str) -> Result<VersionCheck, String> {
    let release: Release = serde_json::from_str(reply).map_err(|_| UNREADABLE)?;
    let latest = order(&release.tag_name).ok_or(UNREADABLE)?;
    let own = order(current).ok_or(UNREADABLE)?;
    let newer = (latest > own && !release.draft && !release.prerelease)
        .then(|| release.tag_name.trim_start_matches('v').to_string());
    Ok(VersionCheck {
        current: current.to_string(),
        newer,
        downloads: DOWNLOADS_URL,
    })
}

/// "1.110.0" or "v1.110.0" as numbers, so that 1.110 is newer than 1.95,
/// then whether it's a full release: 2.0.0-beta.1 comes before 2.0.0
fn order(version: &str) -> Option<([u64; 3], bool)> {
    let version = version.strip_prefix('v').unwrap_or(version);
    let (numbers, full) = match version.split_once('-') {
        Some((numbers, _)) => (numbers, false),
        None => (version, true),
    };
    let numbers: Vec<u64> = numbers
        .split('.')
        .map(|n| n.parse().ok())
        .collect::<Option<_>>()?;
    Some((numbers.try_into().ok()?, full))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn newer(tag: &str, current: &str) -> Option<String> {
        let reply = format!(r#"{{"tag_name":"{tag}","draft":false,"prerelease":false,"id":1}}"#);
        check(&reply, current).unwrap().newer
    }

    #[test]
    fn a_newer_release_is_offered_and_the_same_or_an_older_one_is_not() {
        assert_eq!(newer("v1.110.0", "1.95.0").as_deref(), Some("1.110.0"));
        assert_eq!(newer("v1.135.1", "1.135.0").as_deref(), Some("1.135.1"));
        assert_eq!(newer("v2.0.0", "1.135.0").as_deref(), Some("2.0.0"));
        assert_eq!(newer("v1.135.0", "1.135.0"), None);
        assert_eq!(newer("v1.95.0", "1.110.0"), None);
    }

    #[test]
    fn a_beta_comes_before_its_release() {
        assert_eq!(newer("v2.0.0", "2.0.0-beta.1").as_deref(), Some("2.0.0"));
        assert_eq!(newer("v1.135.0", "2.0.0-beta.1"), None);
    }

    #[test]
    fn drafts_and_prereleases_are_ignored() {
        for flag in ["draft", "prerelease"] {
            let reply = format!(r#"{{"tag_name":"v9.0.0","{flag}":true}}"#);
            assert_eq!(check(&reply, "1.135.0").unwrap().newer, None, "{flag}");
        }
    }

    #[test]
    fn an_answer_that_is_not_a_release_is_a_plain_message() {
        for reply in [
            "",
            "<html>",
            "{}",
            r#"{"tag_name":"user-guide"}"#,
            r#"{"tag_name":"v1.2.3.4"}"#,
        ] {
            assert_eq!(check(reply, "1.135.0").unwrap_err(), UNREADABLE, "{reply}");
        }
    }

    #[test]
    fn an_error_from_github_and_no_connection_are_plain_messages() {
        assert!(failure(&ureq::Error::StatusCode(403)).contains("error 403"));
        assert!(failure(&ureq::Error::HostNotFound).contains("could not reach GitHub"));
    }

    /// The real question: cargo test -- --ignored asks_github
    #[test]
    #[ignore = "asks GitHub"]
    fn asks_github() {
        assert!(check(&fetch().unwrap(), "1.0.0").unwrap().newer.is_some());
    }
}
