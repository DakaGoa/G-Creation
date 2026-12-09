//! The phone app's static files, embedded so the Rust server serves them without
//! depending on the Electron tree at run time (ADR-002: unchanged bytes).

pub fn mime_for(extension: &str) -> &'static str {
    match extension {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "webmanifest" => "application/manifest+json; charset=utf-8",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "webp" => "image/webp",
        _ => "application/octet-stream",
    }
}

pub fn get(name: &str) -> Option<(&'static str, &'static [u8])> {
    Some(match name {
        "index.html" => (
            "html",
            include_bytes!("../assets/mobile/index.html").as_slice(),
        ),
        "app.js" => ("js", include_bytes!("../assets/mobile/app.js").as_slice()),
        "styles.css" => (
            "css",
            include_bytes!("../assets/mobile/styles.css").as_slice(),
        ),
        "manifest.webmanifest" => (
            "webmanifest",
            include_bytes!("../assets/mobile/manifest.webmanifest").as_slice(),
        ),
        "sw.js" => ("js", include_bytes!("../assets/mobile/sw.js").as_slice()),
        "icon.png" => (
            "png",
            include_bytes!("../assets/mobile/icon.png").as_slice(),
        ),
        "icon-512.png" => (
            "png",
            include_bytes!("../assets/mobile/icon-512.png").as_slice(),
        ),
        _ => return None,
    })
}

/// `path.extname` for a cleaned relative path: the dot and everything after it in
/// the final segment, empty when there is no dot (or it is the first character).
/// The dot is kept so a trailing dot (`"foo."`) counts as an extension, as in JS.
pub fn extension_of(name: &str) -> &str {
    let segment = name.rsplit('/').next().unwrap_or(name);
    match segment.rfind('.') {
        Some(index) if index > 0 => &segment[index..],
        _ => "",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extension_matches_path_extname() {
        assert_eq!(extension_of("app.js"), ".js");
        assert_eq!(extension_of("a/b.c.d"), ".d");
        assert_eq!(extension_of("foo."), ".");
        assert_eq!(extension_of(".hidden"), "");
        assert_eq!(extension_of("a.b/c"), "");
        assert_eq!(extension_of(""), "");
    }

    #[test]
    fn every_embedded_name_is_served() {
        for name in [
            "index.html",
            "app.js",
            "styles.css",
            "manifest.webmanifest",
            "sw.js",
            "icon.png",
            "icon-512.png",
        ] {
            assert!(get(name).is_some(), "{name} is missing from the binary");
        }
    }
}
