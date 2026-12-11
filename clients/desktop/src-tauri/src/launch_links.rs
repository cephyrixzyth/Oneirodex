//! `oneirodex://launch/<game-uuid>` links (HEROIC-LINK-01).
//!
//! A link only *asks*: it names a game, and the companion window decides. The
//! webview looks the game up in its own install records and asks the user
//! before launching, so a link on a web page can never start anything by itself.
//! Everything else about the link (query, fragment, other hosts, user info) is
//! refused here, before the webview hears of it.

use std::sync::Mutex;

use tauri::{Emitter, Manager};

pub const EVENT: &str = "launch-link";

/// The link that arrived before the webview was listening (cold start).
#[derive(Default)]
pub struct PendingLaunchLink(pub Mutex<Option<String>>);

/// The game UUID a well-formed launch link names, lower-cased.
pub fn game_uuid_from_link(raw: &str) -> Option<String> {
    if raw.len() > 128 {
        return None;
    }
    let url = url::Url::parse(raw).ok()?;
    if url.scheme() != "oneirodex"
        || url.host_str() != Some("launch")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let id = url.path().strip_prefix('/')?.trim_end_matches('/');
    let valid = id.len() == 36
        && id.char_indices().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => c == '-',
            _ => c.is_ascii_hexdigit(),
        });
    valid.then(|| id.to_ascii_lowercase())
}

/// Hand the first valid launch link among `links` to the main window.
pub fn forward<R: tauri::Runtime, S: AsRef<str>>(
    app: &tauri::AppHandle<R>,
    links: impl IntoIterator<Item = S>,
) {
    let Some(game) = links
        .into_iter()
        .find_map(|link| game_uuid_from_link(link.as_ref()))
    else {
        return;
    };
    if let Some(pending) = app.try_state::<PendingLaunchLink>() {
        if let Ok(mut slot) = pending.0.lock() {
            *slot = Some(game.clone());
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let _ = app.emit_to("main", EVENT, game);
}

#[tauri::command]
pub fn take_pending_deep_link(pending: tauri::State<'_, PendingLaunchLink>) -> Option<String> {
    pending.0.lock().ok().and_then(|mut slot| slot.take())
}

#[cfg(test)]
mod tests {
    use super::game_uuid_from_link;

    const ID: &str = "0123abcd-4567-89ab-cdef-0123456789ab";

    #[test]
    fn accepts_only_plain_launch_links() {
        assert_eq!(
            game_uuid_from_link(&format!("oneirodex://launch/{ID}")).as_deref(),
            Some(ID)
        );
        assert_eq!(
            game_uuid_from_link(&format!("oneirodex://launch/{}/", ID.to_uppercase())).as_deref(),
            Some(ID)
        );
        for bad in [
            format!("https://launch/{ID}"),
            format!("oneirodex://install/{ID}"),
            format!("oneirodex://launch/{ID}?exe=evil.exe"),
            format!("oneirodex://launch/{ID}#x"),
            format!("oneirodex://user@launch/{ID}"),
            format!("oneirodex://launch/{ID}/extra"),
            "oneirodex://launch/../../etc".to_string(),
            "oneirodex://launch/".to_string(),
            format!("oneirodex://launch/{}", "0".repeat(200)),
        ] {
            assert_eq!(game_uuid_from_link(&bad), None, "{bad}");
        }
    }
}
