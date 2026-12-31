use tauri::Url;

/// Check whether a webview window URL is a trusted local Soqaro Lite origin.
pub fn is_trusted_window_url(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };

    if url.scheme() == "tauri" && host.eq_ignore_ascii_case("localhost") {
        return true;
    }
    if matches!(url.scheme(), "http" | "https") && host.eq_ignore_ascii_case("tauri.localhost") {
        return true;
    }

    #[cfg(debug_assertions)]
    {
        if matches!(url.scheme(), "http" | "https")
            && (host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1")
        {
            return true;
        }
    }

    false
}

/// Reject IPC invocations from windows navigated away from trusted Soqaro Lite origins.
pub fn validate_trusted_caller(window: &tauri::WebviewWindow) -> Result<(), String> {
    let url = window
        .url()
        .map_err(|_| "Failed to inspect caller window URL".to_string())?;
    if !is_trusted_window_url(&url) {
        return Err(format!("Blocked IPC call from untrusted window origin: {url}"));
    }
    Ok(())
}

/// Validate external links before passing them to the OS shell.
pub fn validate_external_url(raw: &str) -> Result<Url, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().any(|ch| ch.is_control()) {
        return Err("Invalid external URL".to_string());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Invalid external URL".to_string())?;
    if !matches!(parsed.scheme(), "https" | "http") {
        return Err("Only http/https external URLs are allowed".to_string());
    }
    if parsed.host_str().is_none() {
        return Err("External URL must include a host".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("External URL must not contain credentials".to_string());
    }
    Ok(parsed)
}
