// src-tauri/src/closing.rs
// Closes the window when the page doesn't answer its close request (Issue #555).
//
// The page listens for the close, to make a backup first (backup-on-close.js),
// and Tauri then leaves the closing to the page. A page that's stuck, or that
// failed to start after a reload, would keep the window open for good. So the
// page says at once that it heard, and the window is closed when it doesn't.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{Manager, Runtime, State, WebviewWindow, WindowEvent};

/// How long the page has to say it heard the close request
const PAGE_ANSWER_LIMIT: Duration = Duration::from_secs(5);

/// Whether the page heard the last close request
#[derive(Default)]
pub struct CloseHeard(AtomicBool);

/// The page heard the close request, and closes the window itself
#[tauri::command]
pub fn close_heard(heard: State<CloseHeard>) {
    heard.0.store(true, Ordering::SeqCst);
}

/// Watch the window's close requests, and close it when the page doesn't answer
pub fn close_if_unanswered<R: Runtime>(window: &WebviewWindow<R>) {
    let target = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { .. } = event {
            target
                .state::<CloseHeard>()
                .0
                .store(false, Ordering::SeqCst);
            let target = target.clone();
            std::thread::spawn(move || {
                std::thread::sleep(PAGE_ANSWER_LIMIT);
                if !target.state::<CloseHeard>().0.load(Ordering::SeqCst) {
                    log::warn!("The page didn't answer the close request; closing the window");
                    let _ = target.destroy();
                }
            });
        }
    });
}
