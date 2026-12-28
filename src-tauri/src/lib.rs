// src-tauri/src/lib.rs
// Tauri application entry point, application state, and command registration.

mod cli;
mod closing;
mod commands;
mod db;
mod window_size;

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};

use tauri::Manager;
use tauri_plugin_window_state::StateFlags;

use commands::cli::CliCommand;

// ── Application state ─────────────────────────────────────────────────────────

pub struct AstryxState {
    pub db: Mutex<rusqlite::Connection>,
    /// The folder holding the database, shown in About (Issue #361)
    pub data_dir: PathBuf,
}

impl AstryxState {
    /// Lock the database for one command. A poisoned lock (a panic while it
    /// was held) becomes a command error rather than a second panic.
    pub fn conn(&self) -> Result<MutexGuard<'_, rusqlite::Connection>, String> {
        self.db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())
    }
}

// ── Application entry point ───────────────────────────────────────────────────

/// The database's folder in the system data folder. A debug build (`just
/// dev`) keeps its own, so trying a migration never touches the installed
/// app's database (Issue #361).
const DATA_FOLDER: &str = if cfg!(debug_assertions) {
    "Astryx-dev"
} else {
    "Astryx"
};

/// Report why the app can't start and exit: in a dialog on a normal start,
/// since no window exists yet, and on stderr either way (Issue #301)
fn cannot_start(message: &str, command_line: bool) -> ! {
    if !command_line {
        rfd::MessageDialog::new()
            .set_level(rfd::MessageLevel::Error)
            .set_title("Astryx can't start")
            .set_description(message)
            .set_buttons(rfd::MessageButtons::Ok)
            .show();
    }
    cli::fail(message)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // WebKitGTK's DMA-BUF renderer crashes its web process on exit with the
    // NVIDIA EGL driver, and the desktop reports the crash. The web process
    // inherits this; a user can set it to 0 to turn it off (Issue #364)
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    // Before anything else, so help and command-line mistakes never start
    // the app or open the database (issue #292)
    let command = cli::parse();

    let command_line = command.is_some();
    // Never the working folder, where an empty database would open as if
    // the user's data were gone (Issue #361)
    let app_data_dir = match dirs_next::data_dir() {
        Some(dir) => dir.join(DATA_FOLDER),
        None => cannot_start(
            "Couldn't find the system data folder, so there's nowhere to keep the database.",
            command_line,
        ),
    };
    if let Err(e) = std::fs::create_dir_all(&app_data_dir) {
        cannot_start(
            &format!(
                "Couldn't create the data folder {}: {e}",
                app_data_dir.display()
            ),
            command_line,
        );
    }

    let _instance_lock = cli::lock_instance(&app_data_dir, command_line);

    let db_conn = db::open_db(&app_data_dir).unwrap_or_else(|e| cannot_start(&e, command_line));

    let state = Arc::new(AstryxState {
        db: Mutex::new(db_conn),
        data_dir: app_data_dir,
    });

    let builder = tauri::Builder::default();
    // A second copy would open the same database and overwrite what this one
    // saved, so it focuses this window and exits instead (Issue #486). First
    // among the plugins. Release builds only: a debug build has its own
    // database but the same identifier, and would otherwise be refused while
    // the installed app runs.
    #[cfg(not(debug_assertions))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        // A command-line run's window stays hidden; leave it that way
        if app.state::<CliCommand>().0.is_some() {
            return;
        }
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }));
    builder
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            // The main window is created here rather than automatically
            // (tauri.conf.json "create": false), hidden on a command-line run
            // (issue #292). Creating it hidden and showing it later leaves
            // its title-bar buttons dead on KDE Wayland.
            let window_config = app
                .config()
                .app
                .windows
                .first()
                .ok_or("tauri.conf.json defines no window")?
                .clone();
            let window = tauri::WebviewWindowBuilder::from_config(app.handle(), &window_config)?
                .visible(app.state::<CliCommand>().0.is_none())
                .build()?;
            // The window-state plugin has restored it by now (Issue #458)
            window_size::keep_restored_size(&window);
            closing::close_if_unanswered(&window);
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        // Size and position are remembered, visibility isn't: a hidden
        // command-line run must not make the next start open hidden (#292)
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .build(),
        )
        .manage(state)
        .manage(CliCommand(command))
        .manage(closing::CloseHeard::default())
        .invoke_handler(tauri::generate_handler![
            // Settings
            commands::settings::get_settings,
            commands::settings::save_settings,
            commands::settings::get_target_version,
            commands::settings::set_target_version,
            commands::settings::get_target_meta,
            commands::settings::set_target_meta,
            // Locations
            commands::locations::get_all_locations,
            commands::locations::save_location,
            commands::locations::delete_location,
            // Telescopes
            commands::telescopes::get_all_telescopes,
            commands::telescopes::save_telescope,
            commands::telescopes::delete_telescope,
            // Sensors
            commands::sensors::get_all_sensors,
            commands::sensors::save_sensor,
            commands::sensors::delete_sensor,
            // Filters
            commands::filters::get_all_filters,
            commands::filters::save_filter,
            commands::filters::delete_filter,
            // Targets
            commands::targets::get_all_targets,
            commands::targets::save_target,
            commands::targets::save_targets_bulk,
            commands::targets::delete_all_targets,
            // Pinned Targets
            commands::pinned_targets::get_all_pinned_targets,
            commands::pinned_targets::save_pinned_target,
            commands::pinned_targets::delete_pinned_target,
            commands::pinned_targets::clear_pinned_targets,
            commands::target_notes::get_all_target_notes,
            commands::target_notes::save_target_note,
            commands::target_notes::delete_target_note,
            commands::target_notes::clear_target_notes,
            // To Do Targets
            commands::todo_targets::get_all_todo_targets,
            commands::todo_targets::save_todo_target,
            commands::todo_targets::delete_todo_target,
            commands::todo_targets::clear_todo_targets,
            // Imaging Projects
            commands::imaging_projects::get_all_projects,
            commands::imaging_projects::get_project,
            commands::imaging_projects::create_project,
            commands::imaging_projects::update_project,
            commands::imaging_projects::delete_project,
            // Imaging Sessions
            commands::imaging_sessions::get_all_sessions,
            commands::imaging_sessions::get_session,
            commands::imaging_sessions::create_session,
            commands::imaging_sessions::update_session,
            commands::imaging_sessions::delete_session,
            // Imaging Programs
            commands::imaging_programs::get_all_programs,
            commands::imaging_programs::get_program,
            commands::imaging_programs::create_program,
            commands::imaging_programs::update_program,
            commands::imaging_programs::delete_program,
            // Database
            commands::database::get_database_info,
            // Backup
            commands::backup::read_zip_backup,
            commands::backup::write_backup_file,
            commands::backup::prune_backups,
            commands::backup::restore_stores,
            // A backup before closing (Issue #555)
            closing::close_heard,
            // Minor planet orbits (Issue #462)
            commands::minor_planets::fetch_mpc_orbit,
            // Asteroid orbits for the field check (Issue #531)
            commands::asteroids::get_asteroid_orbits,
            commands::asteroids::download_asteroid_orbits,
            commands::asteroids::fetch_asteroid_epoch,
            commands::asteroids::identify_asteroids,
            commands::asteroids::fetch_asteroid_elements,
            // The app's own version
            commands::new_version::check_new_version,
            // Tutorial Progress
            commands::tutorial_progress::get_tutorial_progress,
            commands::tutorial_progress::save_tutorial_progress,
            commands::tutorial_progress::delete_tutorial_progress,
            // Command line
            commands::cli::get_cli_command,
            commands::cli::cli_write_stderr,
            commands::cli::cli_write_stdout,
            commands::cli::cli_read_file,
            commands::cli::cli_exit,
        ])
        .run(tauri::generate_context!())
        // A webview that can't start says so; a Windows GUI app has no console (Issue #453)
        .unwrap_or_else(|e| {
            cannot_start(&format!("Couldn't start the app window: {e}"), command_line)
        });
}

// ----------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::DATA_FOLDER;

    /// `cargo test` builds with debug assertions, as `just dev` does: its
    /// database stays out of the installed app's folder (Issue #446)
    #[test]
    fn a_debug_build_keeps_its_own_data_folder() {
        assert_eq!(DATA_FOLDER, "Astryx-dev");
    }
}
