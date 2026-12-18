// src-tauri/src/commands/sensors.rs

use crate::AstryxState;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub fn get_all_sensors(state: State<Arc<AstryxState>>) -> Result<Vec<serde_json::Value>, String> {
    sql::get_all_sensors(&*state.conn()?)
}

#[tauri::command]
pub fn save_sensor(
    sensor: serde_json::Value,
    state: State<Arc<AstryxState>>,
) -> Result<(), String> {
    sql::save_sensor(&*state.conn()?, &sensor)
}

#[tauri::command]
pub fn delete_sensor(name: String, state: State<Arc<AstryxState>>) -> Result<(), String> {
    sql::delete_sensor(&*state.conn()?, &name)
}

// ── Database ──────────────────────────────────────────────────────────────────

pub(crate) mod sql {
    use rusqlite::Connection;
    use serde_json::{Map, Value};

    /// The optional text fields for PixInsight's SPCC (Issue #504) and the
    /// sensor's role, 'guide' for a guide camera (Issue #506), JSON name
    /// and column
    const TEXT_FIELDS: [(&str, &str); 6] = [
        ("fitsCameraName", "fits_camera_name"),
        ("qeCurve", "qe_curve"),
        ("colorFilterCurveR", "color_filter_curve_r"),
        ("colorFilterCurveG", "color_filter_curve_g"),
        ("colorFilterCurveB", "color_filter_curve_b"),
        ("role", "role"),
    ];

    /// A sensor record, with only the optional fields it has (Issue #504)
    pub fn get_all_sensors(conn: &Connection) -> Result<Vec<Value>, String> {
        let mut stmt = conn
            .prepare(&format!(
                "SELECT name, resolution_x, resolution_y, pixel_size_x, pixel_size_y, {}
                 FROM sensors ORDER BY name",
                TEXT_FIELDS.map(|(_, column)| column).join(", ")
            ))
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                let mut record = Map::new();
                record.insert("name".into(), Value::String(row.get(0)?));
                record.insert("resolutionX".into(), row.get::<_, i64>(1)?.into());
                record.insert("resolutionY".into(), row.get::<_, i64>(2)?.into());
                record.insert("pixelSizeX".into(), row.get::<_, f64>(3)?.into());
                record.insert("pixelSizeY".into(), row.get::<_, f64>(4)?.into());
                for (i, (field, _)) in TEXT_FIELDS.iter().enumerate() {
                    if let Some(text) = row.get::<_, Option<String>>(i + 5)? {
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

    pub fn save_sensor(conn: &Connection, sensor: &Value) -> Result<(), String> {
        let text = |field: &str| sensor.get(field).and_then(Value::as_str);
        conn.execute(
            &format!(
                "INSERT INTO sensors (name, resolution_x, resolution_y, pixel_size_x, pixel_size_y, {})
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                 ON CONFLICT(name) DO UPDATE SET
                     resolution_x = excluded.resolution_x,
                     resolution_y = excluded.resolution_y,
                     pixel_size_x = excluded.pixel_size_x,
                     pixel_size_y = excluded.pixel_size_y, {}",
                TEXT_FIELDS.map(|(_, column)| column).join(", "),
                TEXT_FIELDS
                    .map(|(_, column)| format!("{column} = excluded.{column}"))
                    .join(", ")
            ),
            rusqlite::params![
                sensor["name"].as_str().ok_or("missing name")?,
                sensor["resolutionX"]
                    .as_i64()
                    .ok_or("missing resolutionX")?,
                sensor["resolutionY"]
                    .as_i64()
                    .ok_or("missing resolutionY")?,
                sensor["pixelSizeX"].as_f64().ok_or("missing pixelSizeX")?,
                sensor["pixelSizeY"].as_f64().ok_or("missing pixelSizeY")?,
                text(TEXT_FIELDS[0].0),
                text(TEXT_FIELDS[1].0),
                text(TEXT_FIELDS[2].0),
                text(TEXT_FIELDS[3].0),
                text(TEXT_FIELDS[4].0),
                text(TEXT_FIELDS[5].0),
            ],
        )
        .map(|_| ())
        .map_err(|e| e.to_string())
    }

    pub fn delete_sensor(conn: &Connection, name: &str) -> Result<(), String> {
        conn.execute(
            "DELETE FROM sensors WHERE name = ?1",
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

    fn asi2600() -> serde_json::Value {
        json!({
            "name": "ASI2600MC Pro", "resolutionX": 6248, "resolutionY": 4176,
            "pixelSizeX": 3.76, "pixelSizeY": 3.76,
        })
    }

    #[test]
    fn sensor_round_trips_every_field() {
        let conn = test_conn();
        save_sensor(&conn, &asi2600()).unwrap();
        assert_eq!(get_all_sensors(&conn).unwrap(), vec![asi2600()]);
    }

    fn asi533() -> serde_json::Value {
        json!({
            "name": "ASI533MC Pro", "resolutionX": 3008, "resolutionY": 3008,
            "pixelSizeX": 3.76, "pixelSizeY": 3.76,
            "fitsCameraName": "ZWO ASI533MC Pro",
            "qeCurve": "Sony IMX411/455/461/533/571",
            "colorFilterCurveR": "Sony Color Sensor R",
            "colorFilterCurveG": "Sony Color Sensor G",
            "colorFilterCurveB": "Sony Color Sensor B",
        })
    }

    #[test]
    fn a_sensor_round_trips_its_spcc_fields() {
        let conn = test_conn();
        save_sensor(&conn, &asi533()).unwrap();
        assert_eq!(get_all_sensors(&conn).unwrap(), vec![asi533()]);
    }

    #[test]
    fn a_guide_camera_round_trips_its_role() {
        let conn = test_conn();
        let guide_camera = json!({
            "name": "ASI120MM Mini", "resolutionX": 1280, "resolutionY": 960,
            "pixelSizeX": 3.75, "pixelSizeY": 3.75, "role": "guide",
        });
        save_sensor(&conn, &guide_camera).unwrap();
        assert_eq!(get_all_sensors(&conn).unwrap(), vec![guide_camera]);
    }

    #[test]
    fn saving_without_the_spcc_fields_clears_them() {
        let conn = test_conn();
        save_sensor(&conn, &asi533()).unwrap();
        let mut plain = asi533();
        for field in [
            "fitsCameraName",
            "qeCurve",
            "colorFilterCurveR",
            "colorFilterCurveG",
            "colorFilterCurveB",
        ] {
            plain.as_object_mut().unwrap().remove(field);
        }
        save_sensor(&conn, &plain).unwrap();
        assert_eq!(get_all_sensors(&conn).unwrap(), vec![plain]);
    }

    #[test]
    fn save_updates_existing_sensor() {
        let conn = test_conn();
        save_sensor(&conn, &asi2600()).unwrap();
        let mut binned = asi2600();
        binned["pixelSizeX"] = json!(7.52);
        binned["pixelSizeY"] = json!(7.52);
        save_sensor(&conn, &binned).unwrap();
        assert_eq!(get_all_sensors(&conn).unwrap(), vec![binned]);
    }

    #[test]
    fn fractional_resolution_is_rejected() {
        let conn = test_conn();
        let mut sensor = asi2600();
        sensor["resolutionX"] = json!(6248.5);
        assert_eq!(
            save_sensor(&conn, &sensor).unwrap_err(),
            "missing resolutionX"
        );
    }

    #[test]
    fn delete_removes_sensor() {
        let conn = test_conn();
        save_sensor(&conn, &asi2600()).unwrap();
        delete_sensor(&conn, "ASI2600MC Pro").unwrap();
        assert!(get_all_sensors(&conn).unwrap().is_empty());
    }
}

// ----------------------------------------------------------------------
