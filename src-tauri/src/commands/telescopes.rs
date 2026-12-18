// src-tauri/src/commands/telescopes.rs

use crate::AstryxState;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub fn get_all_telescopes(
    state: State<Arc<AstryxState>>,
) -> Result<Vec<serde_json::Value>, String> {
    sql::get_all_telescopes(&*state.conn()?)
}

/// Save a telescope (insert or replace by name).
#[tauri::command]
pub fn save_telescope(
    telescope: serde_json::Value,
    state: State<Arc<AstryxState>>,
) -> Result<(), String> {
    sql::save_telescope(&*state.conn()?, &telescope)
}

#[tauri::command]
pub fn delete_telescope(name: String, state: State<Arc<AstryxState>>) -> Result<(), String> {
    sql::delete_telescope(&*state.conn()?, &name)
}

// ── Database ──────────────────────────────────────────────────────────────────

pub(crate) mod sql {
    use rusqlite::Connection;
    use serde_json::{Map, Value};

    /// The optional guide-gear fields, JSON name and column (Issue #506)
    const TEXT_FIELDS: [(&str, &str); 3] = [
        ("role", "role"),
        ("guideScope", "guide_scope"),
        ("guideCamera", "guide_camera"),
    ];

    /// A telescope record, with only the optional fields it has (Issue #506)
    pub fn get_all_telescopes(conn: &Connection) -> Result<Vec<Value>, String> {
        let mut stmt = conn
            .prepare(&format!(
                "SELECT name, focal_length, aperture, multiplier, {} FROM telescopes ORDER BY name",
                TEXT_FIELDS.map(|(_, column)| column).join(", ")
            ))
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                let mut record = Map::new();
                record.insert("name".into(), Value::String(row.get(0)?));
                record.insert("focalLength".into(), row.get::<_, f64>(1)?.into());
                record.insert("aperture".into(), row.get::<_, f64>(2)?.into());
                record.insert("multiplier".into(), row.get::<_, f64>(3)?.into());
                for (i, (field, _)) in TEXT_FIELDS.iter().enumerate() {
                    if let Some(text) = row.get::<_, Option<String>>(i + 4)? {
                        record.insert((*field).into(), Value::String(text));
                    }
                }
                Ok(Value::Object(record))
            })
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;

        Ok(rows)
    }

    pub fn save_telescope(conn: &Connection, telescope: &Value) -> Result<(), String> {
        let text = |field: &str| telescope.get(field).and_then(Value::as_str);
        conn.execute(
            &format!(
                "INSERT INTO telescopes (name, focal_length, aperture, multiplier, {})
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(name) DO UPDATE SET
                     focal_length = excluded.focal_length,
                     aperture     = excluded.aperture,
                     multiplier   = excluded.multiplier, {}",
                TEXT_FIELDS.map(|(_, column)| column).join(", "),
                TEXT_FIELDS
                    .map(|(_, column)| format!("{column} = excluded.{column}"))
                    .join(", ")
            ),
            rusqlite::params![
                telescope["name"].as_str().ok_or("missing name")?,
                telescope["focalLength"]
                    .as_f64()
                    .ok_or("missing focalLength")?,
                telescope["aperture"].as_f64().ok_or("missing aperture")?,
                telescope["multiplier"]
                    .as_f64()
                    .ok_or("missing multiplier")?,
                text(TEXT_FIELDS[0].0),
                text(TEXT_FIELDS[1].0),
                text(TEXT_FIELDS[2].0),
            ],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
    }

    pub fn delete_telescope(conn: &Connection, name: &str) -> Result<(), String> {
        conn.execute(
            "DELETE FROM telescopes WHERE name = ?1",
            rusqlite::params![name],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::sql::*;
    use crate::db::test_conn;
    use serde_json::json;

    fn redcat() -> serde_json::Value {
        json!({ "name": "RedCat 51", "focalLength": 250.0, "aperture": 51.0, "multiplier": 1.0 })
    }

    #[test]
    fn telescope_round_trips_every_field() {
        let conn = test_conn();
        save_telescope(&conn, &redcat()).unwrap();
        assert_eq!(get_all_telescopes(&conn).unwrap(), vec![redcat()]);
    }

    fn evostar() -> serde_json::Value {
        json!({
            "name": "Evostar 72", "focalLength": 420.0, "aperture": 72.0, "multiplier": 0.85,
            "guideScope": "Mini Guide 120", "guideCamera": "ASI120MM Mini",
        })
    }

    #[test]
    fn a_telescope_round_trips_its_guide_gear() {
        let conn = test_conn();
        let guide_scope = json!({
            "name": "Mini Guide 120", "focalLength": 120.0, "aperture": 30.0, "multiplier": 1.0,
            "role": "guide",
        });
        save_telescope(&conn, &evostar()).unwrap();
        save_telescope(&conn, &guide_scope).unwrap();
        assert_eq!(
            get_all_telescopes(&conn).unwrap(),
            vec![evostar(), guide_scope]
        );
    }

    #[test]
    fn saving_without_the_guide_gear_clears_it() {
        let conn = test_conn();
        save_telescope(&conn, &evostar()).unwrap();
        let mut plain = evostar();
        for field in ["guideScope", "guideCamera"] {
            plain.as_object_mut().unwrap().remove(field);
        }
        save_telescope(&conn, &plain).unwrap();
        assert_eq!(get_all_telescopes(&conn).unwrap(), vec![plain]);
    }

    #[test]
    fn save_updates_existing_telescope() {
        let conn = test_conn();
        save_telescope(&conn, &redcat()).unwrap();
        let mut reduced = redcat();
        reduced["multiplier"] = json!(0.8);
        save_telescope(&conn, &reduced).unwrap();
        assert_eq!(get_all_telescopes(&conn).unwrap(), vec![reduced]);
    }

    #[test]
    fn returned_in_name_order() {
        let conn = test_conn();
        for name in ["Zeta", "Alpha"] {
            let mut t = redcat();
            t["name"] = json!(name);
            save_telescope(&conn, &t).unwrap();
        }
        let names: Vec<_> = get_all_telescopes(&conn)
            .unwrap()
            .iter()
            .map(|t| t["name"].clone())
            .collect();
        assert_eq!(names, vec![json!("Alpha"), json!("Zeta")]);
    }

    #[test]
    fn delete_removes_telescope() {
        let conn = test_conn();
        save_telescope(&conn, &redcat()).unwrap();
        delete_telescope(&conn, "RedCat 51").unwrap();
        assert!(get_all_telescopes(&conn).unwrap().is_empty());
    }
}

// ----------------------------------------------------------------------
