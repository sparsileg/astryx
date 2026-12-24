// src-tauri/src/commands/target_notes.rs
// The user's own imaging notes on targets (#530)

use crate::AstryxState;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub fn get_all_target_notes(
    state: State<Arc<AstryxState>>,
) -> Result<Vec<serde_json::Value>, String> {
    sql::get_all_target_notes(&*state.conn()?)
}

#[tauri::command]
pub fn save_target_note(
    note: serde_json::Value,
    state: State<Arc<AstryxState>>,
) -> Result<(), String> {
    sql::save_target_note(&*state.conn()?, &note)
}

#[tauri::command]
pub fn delete_target_note(
    designation: String,
    state: State<Arc<AstryxState>>,
) -> Result<(), String> {
    sql::delete_target_note(&*state.conn()?, &designation)
}

#[tauri::command]
pub fn clear_target_notes(state: State<Arc<AstryxState>>) -> Result<(), String> {
    sql::clear_target_notes(&*state.conn()?)
}

// ── Database ──────────────────────────────────────────────────────────────────

pub(crate) mod sql {
    use rusqlite::Connection;

    pub fn get_all_target_notes(conn: &Connection) -> Result<Vec<serde_json::Value>, String> {
        let mut stmt = conn
            .prepare("SELECT designation, text, changed FROM target_notes ORDER BY designation")
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                Ok(serde_json::json!({
                    "designation": row.get::<_, String>(0)?,
                    "text":        row.get::<_, String>(1)?,
                    "changed":     row.get::<_, String>(2)?,
                }))
            })
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;

        Ok(rows)
    }

    /// Saving a designation's note again replaces it, as the web store does.
    pub fn save_target_note(conn: &Connection, note: &serde_json::Value) -> Result<(), String> {
        conn.execute(
            "INSERT INTO target_notes (designation, text, changed)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(designation) DO UPDATE SET text = excluded.text, changed = excluded.changed",
            rusqlite::params![
                note["designation"].as_str().ok_or("missing designation")?,
                note["text"].as_str().ok_or("missing text")?,
                note["changed"].as_str().ok_or("missing changed")?,
            ],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
    }

    pub fn delete_target_note(conn: &Connection, designation: &str) -> Result<(), String> {
        conn.execute(
            "DELETE FROM target_notes WHERE designation = ?1",
            rusqlite::params![designation],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
    }

    pub fn clear_target_notes(conn: &Connection) -> Result<(), String> {
        conn.execute("DELETE FROM target_notes", [])
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::sql::*;
    use crate::db::test_conn;
    use serde_json::json;

    fn note(designation: &str, text: &str) -> serde_json::Value {
        json!({ "designation": designation, "text": text, "changed": "2026-12-24T20:00:00.000Z" })
    }

    #[test]
    fn a_note_round_trips_with_its_line_breaks() {
        let conn = test_conn();
        let ic63 = note("IC 63", "Halo from Gamma Cas.\n\nTry 3 nm.\n- 120 s");
        save_target_note(&conn, &ic63).unwrap();
        assert_eq!(get_all_target_notes(&conn).unwrap(), vec![ic63]);
    }

    #[test]
    fn saving_again_replaces_the_note() {
        let conn = test_conn();
        save_target_note(&conn, &note("IC 63", "first")).unwrap();
        save_target_note(&conn, &note("IC 63", "second")).unwrap();
        assert_eq!(
            get_all_target_notes(&conn).unwrap(),
            vec![note("IC 63", "second")]
        );
    }

    #[test]
    fn a_note_missing_a_field_is_an_error() {
        let conn = test_conn();
        assert!(save_target_note(&conn, &json!({ "designation": "IC 63", "text": "x" })).is_err());
        assert!(get_all_target_notes(&conn).unwrap().is_empty());
    }

    #[test]
    fn delete_and_clear() {
        let conn = test_conn();
        for name in ["IC 63", "M 31", "M 42"] {
            save_target_note(&conn, &note(name, "x")).unwrap();
        }
        delete_target_note(&conn, "M 31").unwrap();
        assert_eq!(get_all_target_notes(&conn).unwrap().len(), 2);
        clear_target_notes(&conn).unwrap();
        assert!(get_all_target_notes(&conn).unwrap().is_empty());
    }
}

// ----------------------------------------------------------------------
