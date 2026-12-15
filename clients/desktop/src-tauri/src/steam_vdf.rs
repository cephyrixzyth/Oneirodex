//! Steam's binary VDF format (`shortcuts.vdf`) and non-Steam shortcut ids (INSP-9).
//!
//! Pure logic with no Tauri or file-system calls, so it is unit-tested on its
//! own. Every string and key is kept as raw bytes: entries other launchers
//! wrote must round-trip byte-for-byte, whatever encoding they used.
//!
//! Oneirodex only ever touches shortcuts whose launch options are one of its
//! own `oneirodex://launch/<game>` links. Everything else in the file is kept
//! in order, untouched.

pub const LINK_PREFIX: &str = "oneirodex://launch/";
pub const TAG: &str = "Oneirodex";

const T_MAP: u8 = 0x00;
const T_STR: u8 = 0x01;
const T_INT: u8 = 0x02;
const T_FLOAT: u8 = 0x03;
const T_U64: u8 = 0x07;
const T_END: u8 = 0x08;
const MAX_DEPTH: usize = 16;

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Map(Vec<(Vec<u8>, Value)>),
    Str(Vec<u8>),
    Int(u32),
    /// A float or 64-bit value we never interpret but must write back.
    Raw(u8, Vec<u8>),
}

pub type Map = Vec<(Vec<u8>, Value)>;

fn read_cstr(buf: &[u8], pos: &mut usize) -> Result<Vec<u8>, String> {
    let start = *pos;
    let end = buf[start..]
        .iter()
        .position(|b| *b == 0)
        .ok_or("shortcuts.vdf: unterminated string")?;
    *pos = start + end + 1;
    Ok(buf[start..start + end].to_vec())
}

fn read_fixed(buf: &[u8], pos: &mut usize, len: usize) -> Result<Vec<u8>, String> {
    if buf.len() < *pos + len {
        return Err("shortcuts.vdf: truncated value".into());
    }
    let out = buf[*pos..*pos + len].to_vec();
    *pos += len;
    Ok(out)
}

fn read_map(buf: &[u8], pos: &mut usize, depth: usize) -> Result<Map, String> {
    if depth > MAX_DEPTH {
        return Err("shortcuts.vdf: nested too deeply".into());
    }
    let mut out = Vec::new();
    loop {
        let Some(&kind) = buf.get(*pos) else {
            // A file that ends without its closing markers is still readable.
            return Ok(out);
        };
        *pos += 1;
        if kind == T_END {
            return Ok(out);
        }
        let name = read_cstr(buf, pos)?;
        let value = match kind {
            T_MAP => Value::Map(read_map(buf, pos, depth + 1)?),
            T_STR => Value::Str(read_cstr(buf, pos)?),
            T_INT => {
                let raw = read_fixed(buf, pos, 4)?;
                Value::Int(u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]))
            }
            T_FLOAT => Value::Raw(T_FLOAT, read_fixed(buf, pos, 4)?),
            T_U64 => Value::Raw(T_U64, read_fixed(buf, pos, 8)?),
            other => return Err(format!("shortcuts.vdf: unknown field type {other:#04x}")),
        };
        out.push((name, value));
    }
}

/// Parse a whole `shortcuts.vdf`. An empty file is an empty root.
pub fn parse(buf: &[u8]) -> Result<Map, String> {
    let mut pos = 0;
    read_map(buf, &mut pos, 0)
}

fn write_map(map: &Map, out: &mut Vec<u8>) {
    for (name, value) in map {
        let kind = match value {
            Value::Map(_) => T_MAP,
            Value::Str(_) => T_STR,
            Value::Int(_) => T_INT,
            Value::Raw(kind, _) => *kind,
        };
        out.push(kind);
        out.extend_from_slice(name);
        out.push(0);
        match value {
            Value::Map(inner) => write_map(inner, out),
            Value::Str(text) => {
                out.extend_from_slice(text);
                out.push(0);
            }
            Value::Int(number) => out.extend_from_slice(&number.to_le_bytes()),
            Value::Raw(_, bytes) => out.extend_from_slice(bytes),
        }
    }
    out.push(T_END);
}

pub fn serialize(root: &Map) -> Vec<u8> {
    let mut out = Vec::new();
    write_map(root, &mut out);
    out
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for byte in bytes {
        crc ^= u32::from(*byte);
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

/// The id Steam gives a non-Steam shortcut; its artwork files are named after it.
pub fn shortcut_app_id(exe: &str, name: &str) -> u32 {
    let mut key = exe.as_bytes().to_vec();
    key.extend_from_slice(name.as_bytes());
    crc32(&key) | 0x8000_0000
}

/// One game Oneirodex wants on Steam's library.
#[derive(Clone, Debug, PartialEq)]
pub struct Shortcut {
    pub game_uuid: String,
    pub name: String,
    /// Quoted executable Steam runs.
    pub exe: String,
    /// Quoted working directory.
    pub start_dir: String,
}

impl Shortcut {
    pub fn launch_options(&self) -> String {
        format!("{LINK_PREFIX}{}", self.game_uuid)
    }

    pub fn app_id(&self) -> u32 {
        shortcut_app_id(&self.exe, &self.name)
    }
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct MergeReport {
    pub added: usize,
    pub updated: usize,
    pub removed: usize,
    pub kept_other: usize,
}

fn eq_key(a: &[u8], b: &str) -> bool {
    a.eq_ignore_ascii_case(b.as_bytes())
}

fn field<'a>(entry: &'a Map, key: &str) -> Option<&'a Value> {
    entry.iter().find(|(k, _)| eq_key(k, key)).map(|(_, v)| v)
}

fn set_field(entry: &mut Map, key: &str, value: Value) {
    if let Some(slot) = entry.iter_mut().find(|(k, _)| eq_key(k, key)) {
        slot.1 = value;
    } else {
        entry.push((key.as_bytes().to_vec(), value));
    }
}

/// The game a shortcut launches, when it is one of ours.
pub fn managed_game(entry: &Map) -> Option<String> {
    let Some(Value::Str(options)) = field(entry, "LaunchOptions") else {
        return None;
    };
    let text = std::str::from_utf8(options).ok()?.trim();
    let id = text.strip_prefix(LINK_PREFIX)?;
    let valid = id.len() == 36
        && id.char_indices().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => c == '-',
            _ => c.is_ascii_hexdigit(),
        });
    valid.then(|| id.to_ascii_lowercase())
}

fn str_value(text: &str) -> Value {
    Value::Str(text.as_bytes().to_vec())
}

fn new_entry(shortcut: &Shortcut) -> Map {
    vec![
        (b"appid".to_vec(), Value::Int(shortcut.app_id())),
        (b"AppName".to_vec(), str_value(&shortcut.name)),
        (b"Exe".to_vec(), str_value(&shortcut.exe)),
        (b"StartDir".to_vec(), str_value(&shortcut.start_dir)),
        (b"icon".to_vec(), str_value("")),
        (b"ShortcutPath".to_vec(), str_value("")),
        (
            b"LaunchOptions".to_vec(),
            str_value(&shortcut.launch_options()),
        ),
        (b"IsHidden".to_vec(), Value::Int(0)),
        (b"AllowDesktopConfig".to_vec(), Value::Int(1)),
        (b"AllowOverlay".to_vec(), Value::Int(1)),
        (b"OpenVR".to_vec(), Value::Int(0)),
        (b"Devkit".to_vec(), Value::Int(0)),
        (b"DevkitGameID".to_vec(), str_value("")),
        (b"DevkitOverrideAppID".to_vec(), Value::Int(0)),
        (b"LastPlayTime".to_vec(), Value::Int(0)),
        (b"FlatpakAppID".to_vec(), str_value("")),
        (
            b"tags".to_vec(),
            Value::Map(vec![(b"0".to_vec(), str_value(TAG))]),
        ),
    ]
}

fn refresh_entry(entry: &mut Map, shortcut: &Shortcut) {
    set_field(entry, "appid", Value::Int(shortcut.app_id()));
    set_field(entry, "AppName", str_value(&shortcut.name));
    set_field(entry, "Exe", str_value(&shortcut.exe));
    set_field(entry, "StartDir", str_value(&shortcut.start_dir));
    set_field(
        entry,
        "LaunchOptions",
        str_value(&shortcut.launch_options()),
    );
}

/// Put `wanted` into a parsed `shortcuts.vdf` root.
///
/// Our existing entries are refreshed in place (keeping Steam's own fields such
/// as last-played time and the user's tags); new games are appended. With
/// `prune`, our entries for games no longer in `wanted` are dropped. Entries
/// that are not ours are never changed. Keys are renumbered 0..n as Steam does.
pub fn merge(root: &Map, wanted: &[Shortcut], prune: bool) -> (Map, MergeReport) {
    let mut report = MergeReport::default();
    let mut root = root.clone();
    let index = match root.iter().position(|(k, _)| eq_key(k, "shortcuts")) {
        Some(index) => index,
        None => {
            root.push((b"shortcuts".to_vec(), Value::Map(Vec::new())));
            root.len() - 1
        }
    };
    let existing = match &root[index].1 {
        Value::Map(entries) => entries.clone(),
        _ => Vec::new(),
    };

    let mut entries: Vec<Map> = Vec::new();
    let mut seen: Vec<String> = Vec::new();
    for (_, value) in existing {
        let Value::Map(mut entry) = value else {
            continue;
        };
        match managed_game(&entry) {
            Some(game) => {
                if seen.contains(&game) {
                    // A duplicate of one of ours: drop it.
                    report.removed += 1;
                    continue;
                }
                if let Some(shortcut) = wanted
                    .iter()
                    .find(|s| s.game_uuid.eq_ignore_ascii_case(&game))
                {
                    refresh_entry(&mut entry, shortcut);
                    report.updated += 1;
                } else if prune {
                    report.removed += 1;
                    continue;
                }
                seen.push(game);
                entries.push(entry);
            }
            None => {
                report.kept_other += 1;
                entries.push(entry);
            }
        }
    }
    for shortcut in wanted {
        let game = shortcut.game_uuid.to_ascii_lowercase();
        if seen.contains(&game) {
            continue;
        }
        seen.push(game);
        entries.push(new_entry(shortcut));
        report.added += 1;
    }

    root[index].1 = Value::Map(
        entries
            .into_iter()
            .enumerate()
            .map(|(i, entry)| (i.to_string().into_bytes(), Value::Map(entry)))
            .collect(),
    );
    (root, report)
}

/// The image format Steam's grid folder accepts, from the file's magic bytes.
pub fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("png")
    } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else {
        None
    }
}

/// The grid file name for a kind of artwork, without extension.
pub fn artwork_stem(app_id: u32, kind: &str) -> Option<String> {
    match kind {
        "portrait" => Some(format!("{app_id}p")),
        "hero" => Some(format!("{app_id}_hero")),
        "header" => Some(format!("{app_id}")),
        "logo" => Some(format!("{app_id}_logo")),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GAME_A: &str = "0123abcd-4567-89ab-cdef-0123456789ab";
    const GAME_B: &str = "11111111-2222-3333-4444-555555555555";

    fn shortcut(game: &str, name: &str) -> Shortcut {
        Shortcut {
            game_uuid: game.into(),
            name: name.into(),
            exe: "\"C:\\Apps\\Oneirodex\\Oneirodex.exe\"".into(),
            start_dir: "\"C:\\Apps\\Oneirodex\\\"".into(),
        }
    }

    fn other_entry() -> Map {
        vec![
            (b"appid".to_vec(), Value::Int(0x8123_4567)),
            (b"AppName".to_vec(), Value::Str(vec![b'G', 0xE9, b'm'])),
            (b"Exe".to_vec(), Value::Str(b"\"D:\\other.exe\"".to_vec())),
            (b"LastPlayTime".to_vec(), Value::Int(1_700_000_000)),
            (
                b"weird".to_vec(),
                Value::Raw(0x07, vec![1, 2, 3, 4, 5, 6, 7, 8]),
            ),
        ]
    }

    #[test]
    fn crc_matches_the_reference_value() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        assert!(shortcut_app_id("a", "b") & 0x8000_0000 != 0);
    }

    #[test]
    fn round_trips_bytes_it_does_not_understand() {
        let root: Map = vec![(
            b"shortcuts".to_vec(),
            Value::Map(vec![(b"0".to_vec(), Value::Map(other_entry()))]),
        )];
        let bytes = serialize(&root);
        assert_eq!(*bytes.last().unwrap(), T_END);
        let parsed = parse(&bytes).unwrap();
        assert_eq!(parsed, root);
        assert_eq!(serialize(&parsed), bytes);
    }

    #[test]
    fn empty_and_broken_files() {
        assert_eq!(parse(&[]).unwrap(), Vec::new());
        assert!(parse(&[T_STR, b'a', 0, b'b']).is_err());
        assert!(parse(&[0x42, b'a', 0]).is_err());
        assert!(parse(&[T_INT, b'a', 0, 1, 2]).is_err());
    }

    #[test]
    fn merge_adds_refreshes_and_keeps_other_launchers() {
        let mut ours = new_entry(&shortcut(GAME_A, "Old Name"));
        set_field(&mut ours, "LastPlayTime", Value::Int(42));
        let root: Map = vec![(
            b"shortcuts".to_vec(),
            Value::Map(vec![
                (b"0".to_vec(), Value::Map(other_entry())),
                (b"1".to_vec(), Value::Map(ours)),
            ]),
        )];
        let wanted = vec![shortcut(GAME_A, "New Name"), shortcut(GAME_B, "Second")];
        let (merged, report) = merge(&root, &wanted, false);
        assert_eq!(
            report,
            MergeReport {
                added: 1,
                updated: 1,
                removed: 0,
                kept_other: 1
            }
        );
        let Value::Map(entries) = &merged[0].1 else {
            panic!()
        };
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[2].0, b"2".to_vec());
        let Value::Map(first) = &entries[0].1 else {
            panic!()
        };
        assert_eq!(first, &other_entry());
        let Value::Map(refreshed) = &entries[1].1 else {
            panic!()
        };
        assert_eq!(field(refreshed, "AppName"), Some(&str_value("New Name")));
        assert_eq!(field(refreshed, "LastPlayTime"), Some(&Value::Int(42)));
        assert_eq!(
            field(refreshed, "appid"),
            Some(&Value::Int(shortcut(GAME_A, "New Name").app_id()))
        );
        let Value::Map(added) = &entries[2].1 else {
            panic!()
        };
        assert_eq!(managed_game(added).as_deref(), Some(GAME_B));
    }

    #[test]
    fn prune_drops_only_our_missing_games_and_duplicates() {
        let root: Map = vec![(
            b"shortcuts".to_vec(),
            Value::Map(vec![
                (b"0".to_vec(), Value::Map(new_entry(&shortcut(GAME_A, "A")))),
                (b"1".to_vec(), Value::Map(other_entry())),
                (b"2".to_vec(), Value::Map(new_entry(&shortcut(GAME_B, "B")))),
                (
                    b"3".to_vec(),
                    Value::Map(new_entry(&shortcut(GAME_B, "B again"))),
                ),
            ]),
        )];
        let (merged, report) = merge(&root, &[shortcut(GAME_B, "B")], true);
        assert_eq!(report.removed, 2);
        assert_eq!(report.updated, 1);
        assert_eq!(report.kept_other, 1);
        let Value::Map(entries) = &merged[0].1 else {
            panic!()
        };
        assert_eq!(entries.len(), 2);
        let (no_prune, _) = merge(&root, &[], false);
        let Value::Map(kept) = &no_prune[0].1 else {
            panic!()
        };
        assert_eq!(kept.len(), 3);
    }

    #[test]
    fn merge_into_an_empty_file_creates_the_root() {
        let (merged, report) = merge(&Vec::new(), &[shortcut(GAME_A, "A")], true);
        assert_eq!(report.added, 1);
        assert!(eq_key(&merged[0].0, "shortcuts"));
        let reparsed = parse(&serialize(&merged)).unwrap();
        assert_eq!(reparsed, merged);
    }

    #[test]
    fn only_wellformed_links_are_ours() {
        let mut entry = other_entry();
        assert_eq!(managed_game(&entry), None);
        set_field(
            &mut entry,
            "LaunchOptions",
            str_value("oneirodex://launch/../x"),
        );
        assert_eq!(managed_game(&entry), None);
        set_field(
            &mut entry,
            "LaunchOptions",
            str_value(&format!("{LINK_PREFIX}{}", GAME_A.to_uppercase())),
        );
        assert_eq!(managed_game(&entry).as_deref(), Some(GAME_A));
    }

    #[test]
    fn artwork_names_and_formats() {
        assert_eq!(artwork_stem(5, "portrait").as_deref(), Some("5p"));
        assert_eq!(artwork_stem(5, "hero").as_deref(), Some("5_hero"));
        assert_eq!(artwork_stem(5, "../x"), None);
        assert_eq!(image_extension(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("jpg"));
        assert_eq!(image_extension(b"GIF89a"), None);
    }
}
