// src-tauri/src/window_size.rs
// Keeps a restored window at the size it closed at (Issue #458).
//
// The window-state plugin saves the window's inner size and restores it with
// set_size. On Linux/GTK the size the window then reports can come out larger
// than the size set, by the frame (title bar, borders or client-side
// decoration). That larger size is saved at close, so each start opened a
// little bigger. After a restore, the first size the window reports is
// compared with the saved one, and a difference no bigger than a frame is
// taken off once. Where the two agree nothing changes.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{Manager, PhysicalSize, Runtime, WebviewWindow, WindowEvent};

/// Larger than any window frame. A bigger difference is a real resize
/// (maximize, the window manager fitting it to the screen), left alone.
const MAX_FRAME_PX: u32 = 200;

/// The size to set so the window reports `saved`, when it reported
/// `reported` after being set to `saved`; None when no correction is needed.
pub fn correction(saved: (u32, u32), reported: (u32, u32)) -> Option<(u32, u32)> {
    let (dw, dh) = (
        reported.0.checked_sub(saved.0)?,
        reported.1.checked_sub(saved.1)?,
    );
    if (dw == 0 && dh == 0) || dw > MAX_FRAME_PX || dh > MAX_FRAME_PX {
        return None;
    }
    Some((saved.0.checked_sub(dw)?, saved.1.checked_sub(dh)?))
}

/// The saved inner size of the window `label`, from the plugin's state file;
/// None when there is none, or the window was saved maximized.
fn saved_size<R: Runtime>(window: &WebviewWindow<R>, label: &str) -> Option<(u32, u32)> {
    let path = window
        .path()
        .app_config_dir()
        .ok()?
        .join(tauri_plugin_window_state::DEFAULT_FILENAME);
    let states: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()?;
    let state = states.get(label)?;
    if state.get("maximized")?.as_bool()? {
        return None;
    }
    Some((
        state.get("width")?.as_u64()? as u32,
        state.get("height")?.as_u64()? as u32,
    ))
}

/// Watch the window's resizes after its restore: the first at or just above
/// the saved size settles it, correcting once when it's above
pub fn keep_restored_size<R: Runtime>(window: &WebviewWindow<R>) {
    let Some(saved) = saved_size(window, window.label()) else {
        return;
    };
    let done = Arc::new(AtomicBool::new(false));
    let target = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Resized(size) = event {
            if done.load(Ordering::SeqCst) {
                return;
            }
            let reported = (size.width, size.height);
            // A size from before the restore is neither, and is passed over
            if reported == saved {
                done.store(true, Ordering::SeqCst);
            } else if let Some((width, height)) = correction(saved, reported) {
                done.store(true, Ordering::SeqCst);
                let _ = target.set_size(PhysicalSize { width, height });
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_reported_at_its_saved_size_is_left_alone() {
        assert_eq!(correction((1910, 1958), (1910, 1958)), None);
    }

    #[test]
    fn a_frame_added_on_restore_is_taken_off() {
        assert_eq!(correction((1910, 1958), (1910, 1995)), Some((1910, 1921)));
        assert_eq!(correction((1200, 800), (1210, 846)), Some((1190, 754)));
    }

    #[test]
    fn a_real_resize_or_a_smaller_window_is_left_alone() {
        assert_eq!(correction((1200, 800), (2560, 1400)), None);
        assert_eq!(correction((1200, 800), (1100, 800)), None);
    }
}
