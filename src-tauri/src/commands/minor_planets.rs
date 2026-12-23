// src-tauri/src/commands/minor_planets.rs
// A minor planet's orbit from the Minor Planet Center (Issue #462). Its
// get-orb API takes a GET with a JSON body, which a webview's fetch can't
// send, so the desktop app asks from here.

use std::time::Duration;

const MPC_ORBIT_URL: &str = "https://data.minorplanetcenter.net/api/get-orb";
const MPC_TIMEOUT: Duration = Duration::from_secs(15);

/// The MPC's answer for one designation, as the JSON text it sent
#[tauri::command]
pub async fn fetch_mpc_orbit(designation: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ureq::get(MPC_ORBIT_URL)
            .config()
            .timeout_global(Some(MPC_TIMEOUT))
            .build()
            .header("Content-Type", "application/json")
            .force_send_body()
            .send(request_body(&designation))
            .map_err(|e| e.to_string())?
            .body_mut()
            .read_to_string()
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

fn request_body(designation: &str) -> String {
    serde_json::json!({ "desig": designation }).to_string()
}

// ----------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_body_quotes_the_designation() {
        assert_eq!(request_body("4"), r#"{"desig":"4"}"#);
        assert_eq!(request_body(r#"a"b"#), r#"{"desig":"a\"b"}"#);
    }
}
