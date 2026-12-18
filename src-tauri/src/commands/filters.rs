// src-tauri/src/commands/filters.rs

use crate::AstryxState;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub fn get_all_filters(state: State<Arc<AstryxState>>) -> Result<Vec<serde_json::Value>, String> {
    sql::get_all_filters(&*state.conn()?)
}

#[tauri::command]
pub fn save_filter(
    filter: serde_json::Value,
    state: State<Arc<AstryxState>>,
) -> Result<(), String> {
    sql::save_filter(&*state.conn()?, &filter)
}

#[tauri::command]
pub fn delete_filter(name: String, state: State<Arc<AstryxState>>) -> Result<(), String> {
    sql::delete_filter(&*state.conn()?, &name)
}

// ── Database ──────────────────────────────────────────────────────────────────

pub(crate) mod sql {
    use rusqlite::Connection;
    use serde_json::{Map, Value};

    /// The optional text fields, JSON name and column (Issue #504)
    const TEXT_FIELDS: [(&str, &str); 4] = [
        ("kind", "kind"),
        ("spccCurve", "spcc_curve"),
        ("maker", "maker"),
        ("model", "model"),
    ];

    /// A filter record: its name, and only the details it has, so a
    /// name-only filter reads back as {name} (Issue #504)
    pub fn get_all_filters(conn: &Connection) -> Result<Vec<Value>, String> {
        let mut stmt = conn
            .prepare(
                "SELECT name, kind, spcc_curve, maker, model, bands
                 FROM filters ORDER BY name",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                let mut record = Map::new();
                record.insert("name".into(), Value::String(row.get(0)?));
                for (i, (field, _)) in TEXT_FIELDS.iter().enumerate() {
                    if let Some(text) = row.get::<_, Option<String>>(i + 1)? {
                        record.insert((*field).into(), Value::String(text));
                    }
                }
                Ok((record, row.get::<_, Option<String>>(5)?))
            })
            .map_err(|e| e.to_string())?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?;

        rows.into_iter()
            .map(|(mut record, bands)| {
                if let Some(bands) = bands {
                    let bands: Value = serde_json::from_str(&bands).map_err(|e| e.to_string())?;
                    record.insert("bands".into(), bands);
                }
                Ok(Value::Object(record))
            })
            .collect()
    }

    /// Saves a filter, replacing the one of that name with all its details
    pub fn save_filter(conn: &Connection, filter: &Value) -> Result<(), String> {
        let text = |field: &str| filter.get(field).and_then(Value::as_str);
        let bands = match filter.get("bands") {
            None | Some(Value::Null) => None,
            Some(bands) => Some(bands.to_string()),
        };
        conn.execute(
            &format!(
                "INSERT INTO filters (name, bands, {})
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(name) DO UPDATE SET
                     bands = excluded.bands, {}",
                TEXT_FIELDS.map(|(_, column)| column).join(", "),
                TEXT_FIELDS
                    .map(|(_, column)| format!("{column} = excluded.{column}"))
                    .join(", ")
            ),
            rusqlite::params![
                filter["name"].as_str().ok_or("missing name")?,
                bands,
                text(TEXT_FIELDS[0].0),
                text(TEXT_FIELDS[1].0),
                text(TEXT_FIELDS[2].0),
                text(TEXT_FIELDS[3].0),
            ],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
    }

    pub fn delete_filter(conn: &Connection, name: &str) -> Result<(), String> {
        conn.execute(
            "DELETE FROM filters WHERE name = ?1",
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

    #[test]
    fn filters_round_trip_in_name_order() {
        let conn = test_conn();
        save_filter(&conn, &json!({ "name": "L-eXtreme" })).unwrap();
        save_filter(&conn, &json!({ "name": "Ha 7nm" })).unwrap();
        assert_eq!(
            get_all_filters(&conn).unwrap(),
            vec![json!({ "name": "Ha 7nm" }), json!({ "name": "L-eXtreme" })]
        );
    }

    fn duo_band() -> serde_json::Value {
        json!({
            "name": "Duo-Band", "kind": "multiband",
            "bands": [
                { "line": "Ha", "wavelengthNm": 656.3, "fwhmNm": 15 },
                { "line": "OIII", "wavelengthNm": 500.7, "fwhmNm": 35 },
            ],
            "maker": "ZWO", "model": "Duo-Band",
        })
    }

    #[test]
    fn a_filter_round_trips_its_details() {
        let conn = test_conn();
        save_filter(&conn, &duo_band()).unwrap();
        let uv_ir =
            json!({ "name": "UV/IR Cut", "kind": "broadband", "spccCurve": "Astronomik L-2" });
        save_filter(&conn, &uv_ir).unwrap();
        assert_eq!(get_all_filters(&conn).unwrap(), vec![duo_band(), uv_ir]);
    }

    #[test]
    fn saving_again_replaces_the_details() {
        let conn = test_conn();
        save_filter(&conn, &duo_band()).unwrap();
        save_filter(&conn, &json!({ "name": "Duo-Band", "kind": "broadband" })).unwrap();
        assert_eq!(
            get_all_filters(&conn).unwrap(),
            vec![json!({ "name": "Duo-Band", "kind": "broadband" })]
        );
    }

    #[test]
    fn delete_removes_filter() {
        let conn = test_conn();
        save_filter(&conn, &json!({ "name": "UV/IR Cut" })).unwrap();
        delete_filter(&conn, "UV/IR Cut").unwrap();
        assert!(get_all_filters(&conn).unwrap().is_empty());
    }
}
