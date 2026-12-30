//! Applies IPS, BPS, UPS, PPF and xdelta (VCDIFF) patches to a copy of a game.
//!
//! The same rules as the server's `utils/rom_patching.py`: a patch with
//! checksums that was made for another dump is refused, and a 512-byte copier
//! header is dropped when the checksum only matches without it. xdelta patches
//! with compressed sections are left to the server.
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;

/// What is held in memory: a game, its patched copy and the patch.
const MOST_BYTES: usize = 1024 * 1024 * 1024;
const MOST_PATCH: u64 = 256 * 1024 * 1024;
const COPIER_HEADER: usize = 512;

const EARLY: &str = "The patch file ends early";
const DAMAGED: &str = "The patch file is damaged";
const OTHER_GAME: &str = "This patch was made for a different version of the game";
const TOO_LARGE: &str = "The game is too large to patch here";

type Done<T> = Result<T, String>;

fn no<T>(why: &str) -> Done<T> {
    Err(why.to_string())
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    Ips,
    Bps,
    Ups,
    Ppf,
    Xdelta,
}

pub fn kind_of(head: &[u8]) -> Option<Kind> {
    if head.starts_with(b"PATCH") {
        Some(Kind::Ips)
    } else if head.starts_with(b"BPS1") {
        Some(Kind::Bps)
    } else if head.starts_with(b"UPS1") {
        Some(Kind::Ups)
    } else if head.starts_with(b"PPF10") || head.starts_with(b"PPF20") || head.starts_with(b"PPF30")
    {
        Some(Kind::Ppf)
    } else if head.starts_with(b"\xd6\xc3\xc4") {
        Some(Kind::Xdelta)
    } else {
        None
    }
}

/// Writes the patched game to `out`, which must not exist yet.
pub fn apply(rom: &Path, patch: &Path, out: &Path) -> Done<()> {
    let text = |error: std::io::Error| error.to_string();
    if patch.metadata().map_err(text)?.len() > MOST_PATCH {
        return no("The patch file is too large");
    }
    let patch = std::fs::read(patch).map_err(text)?;
    let kind = kind_of(&patch).ok_or("Unknown patch format")?;
    if kind == Kind::Ppf {
        // Disc images are patched as a copy on disk.
        return apply_ppf(rom, &patch, out);
    }
    if rom.metadata().map_err(text)?.len() > MOST_BYTES as u64 {
        return no(TOO_LARGE);
    }
    let rom = std::fs::read(rom).map_err(text)?;
    let result = match kind {
        Kind::Ips => apply_ips(rom, &patch, MOST_BYTES),
        Kind::Bps => apply_bps(&rom, &patch, MOST_BYTES),
        Kind::Ups => apply_ups(&rom, &patch, MOST_BYTES),
        _ => apply_xdelta(&rom, &patch, MOST_BYTES),
    }?;
    File::create_new(out)
        .and_then(|mut file| file.write_all(&result))
        .map_err(text)
}

// -- reading a patch ----------------------------------------------------------

struct Reader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Reader<'a> {
    fn new(data: &'a [u8], pos: usize) -> Self {
        Self { data, pos }
    }
    fn done(&self) -> bool {
        self.pos >= self.data.len()
    }
    fn take(&mut self, size: usize) -> Done<&'a [u8]> {
        let end = self.pos.checked_add(size).ok_or(EARLY)?;
        let bytes = self.data.get(self.pos..end).ok_or(EARLY)?;
        self.pos = end;
        Ok(bytes)
    }
    fn byte(&mut self) -> Done<u8> {
        Ok(self.take(1)?[0])
    }
    fn big(&mut self, size: usize) -> Done<usize> {
        Ok(self
            .take(size)?
            .iter()
            .fold(0, |sum, byte| sum << 8 | *byte as usize))
    }
    /// The numbers of BPS and UPS: low bits first, the last byte has the high bit.
    fn number(&mut self) -> Done<usize> {
        let (mut value, mut shift) = (0u64, 1u64);
        loop {
            let byte = self.byte()?;
            let part = u64::from(byte & 0x7f).checked_mul(shift).ok_or(DAMAGED)?;
            value = value.checked_add(part).ok_or(DAMAGED)?;
            if byte & 0x80 != 0 {
                return usize::try_from(value).map_err(|_| DAMAGED.to_string());
            }
            shift = shift.checked_mul(128).ok_or(DAMAGED)?;
            value = value.checked_add(shift).ok_or(DAMAGED)?;
        }
    }
    /// The numbers of VCDIFF: high bits first, the last byte lacks the high bit.
    fn delta_number(&mut self) -> Done<usize> {
        let mut value = 0u64;
        for _ in 0..9 {
            let byte = self.byte()?;
            value = value << 7 | u64::from(byte & 0x7f);
            if byte & 0x80 == 0 {
                return usize::try_from(value).map_err(|_| DAMAGED.to_string());
            }
        }
        no(DAMAGED)
    }
}

fn blank(size: usize, most: usize) -> Done<Vec<u8>> {
    if size > most {
        return no(TOO_LARGE);
    }
    let mut out = Vec::new();
    out.try_reserve_exact(size).map_err(|_| TOO_LARGE)?;
    out.resize(size, 0);
    Ok(out)
}

/// A place moved by a signed step, whose lowest bit is the sign.
fn step(from: usize, by: usize) -> Done<usize> {
    let far = by >> 1;
    if by & 1 != 0 {
        from.checked_sub(far)
    } else {
        from.checked_add(far)
    }
    .ok_or_else(|| DAMAGED.to_string())
}

// -- IPS ------------------------------------------------------------------------

fn apply_ips(mut out: Vec<u8>, patch: &[u8], most: usize) -> Done<Vec<u8>> {
    let mut reader = Reader::new(patch, 5);
    loop {
        let left = patch.len() - reader.pos;
        // "EOF" is also a place in the game, so it only ends the patch at its end.
        if (left == 3 || left == 6) && patch[reader.pos..].starts_with(b"EOF") {
            reader.pos += 3;
            if left == 6 {
                out.truncate(reader.big(3)?);
            }
            return Ok(out);
        }
        let at = reader.big(3)?;
        let size = reader.big(2)?;
        let run = if size == 0 { reader.big(2)? } else { 0 };
        let data = reader.take(if size == 0 { 1 } else { size })?;
        let end = at + size.max(run);
        if end > most {
            return no(TOO_LARGE);
        }
        if end > out.len() {
            out.resize(end, 0);
        }
        if size == 0 {
            out[at..end].fill(data[0]);
        } else {
            out[at..end].copy_from_slice(data);
        }
    }
}

// -- BPS and UPS ------------------------------------------------------------------

/// The checksums of the game and of the patched game, once the patch's own fits.
fn footer(patch: &[u8]) -> Done<(u32, u32)> {
    if patch.len() < 16 {
        return no(EARLY);
    }
    let sum = |back: usize| {
        let at = patch.len() - back;
        u32::from_le_bytes([patch[at], patch[at + 1], patch[at + 2], patch[at + 3]])
    };
    if crc32fast::hash(&patch[..patch.len() - 4]) != sum(4) {
        return no(DAMAGED);
    }
    Ok((sum(12), sum(8)))
}

fn without_header(rom: &[u8], sum: u32) -> Done<&[u8]> {
    if crc32fast::hash(rom) == sum {
        return Ok(rom);
    }
    if rom.len() % 1024 == COPIER_HEADER && crc32fast::hash(&rom[COPIER_HEADER..]) == sum {
        return Ok(&rom[COPIER_HEADER..]);
    }
    no(OTHER_GAME)
}

fn apply_bps(rom: &[u8], patch: &[u8], most: usize) -> Done<Vec<u8>> {
    let (source_sum, target_sum) = footer(patch)?;
    let source = without_header(rom, source_sum)?;
    let mut reader = Reader::new(&patch[..patch.len() - 12], 4);
    if reader.number()? != source.len() {
        return no(OTHER_GAME);
    }
    let size = reader.number()?;
    let about = reader.number()?;
    reader.take(about)?;
    let mut out = blank(size, most)?;
    let (mut at, mut source_at, mut out_at) = (0usize, 0usize, 0usize);
    while !reader.done() {
        let word = reader.number()?;
        let length = (word >> 2) + 1;
        let end = at
            .checked_add(length)
            .filter(|end| *end <= size)
            .ok_or(DAMAGED)?;
        match word & 3 {
            0 => out[at..end].copy_from_slice(source.get(at..end).ok_or(DAMAGED)?),
            1 => out[at..end].copy_from_slice(reader.take(length)?),
            2 => {
                source_at = step(source_at, reader.number()?)?;
                let stop = source_at.checked_add(length).ok_or(DAMAGED)?;
                out[at..end].copy_from_slice(source.get(source_at..stop).ok_or(DAMAGED)?);
                source_at = stop;
            }
            _ => {
                out_at = step(out_at, reader.number()?)?;
                if out_at >= at {
                    return no(DAMAGED);
                }
                repeat(&mut out, out_at, at, length);
                out_at += length;
            }
        }
        at = end;
    }
    if crc32fast::hash(&out) != target_sum {
        return no("The patched game does not match the patch's checksum");
    }
    Ok(out)
}

/// Copies within one buffer to a later place; what was just written may be read again.
fn repeat(out: &mut [u8], from: usize, to: usize, length: usize) {
    let mut done = 0;
    while done < length {
        let part = (to + done - from).min(length - done);
        out.copy_within(from..from + part, to + done);
        done += part;
    }
}

fn apply_ups(rom: &[u8], patch: &[u8], most: usize) -> Done<Vec<u8>> {
    let (first_sum, second_sum) = footer(patch)?;
    let mut reader = Reader::new(&patch[..patch.len() - 12], 4);
    let first_size = reader.number()?;
    let second_size = reader.number()?;
    // The same patch also turns the patched game back.
    let (source, size, sum) =
        if rom.len() == second_size && crc32fast::hash(rom) == second_sum && !rom.is_empty() {
            (rom, first_size, first_sum)
        } else {
            (without_header(rom, first_sum)?, second_size, second_sum)
        };
    let mut out = blank(size, most)?;
    let shared = size.min(source.len());
    out[..shared].copy_from_slice(&source[..shared]);
    let mut at = 0usize;
    while !reader.done() {
        at = at.checked_add(reader.number()?).ok_or(DAMAGED)?;
        while !reader.done() {
            let change = reader.byte()?;
            if change == 0 {
                break;
            }
            if let Some(byte) = out.get_mut(at) {
                *byte ^= change;
            }
            at += 1;
        }
        at += 1;
    }
    if crc32fast::hash(&out) != sum {
        return no(OTHER_GAME);
    }
    Ok(out)
}

// -- PPF ----------------------------------------------------------------------------

/// The block of a disc image that PPF compares.
const PPF_BLOCK: u64 = 0x9320;

fn apply_ppf(rom: &Path, patch: &[u8], out: &Path) -> Done<()> {
    let text = |error: std::io::Error| error.to_string();
    let head = patch.get(..60).ok_or(EARLY)?;
    let (start, wide, undo, block) = match head[3] {
        b'1' => (56, 4, false, None),
        b'2' => (1084, 4, false, patch.get(60..1084)),
        _ => (
            if head[57] != 0 { 1084 } else { 60 },
            8,
            head[58] != 0,
            None,
        ),
    };
    let length = rom.metadata().map_err(text)?.len();
    if head[3] == b'2' {
        let expected = u32::from_le_bytes([head[56], head[57], head[58], head[59]]);
        if expected != 0 && u64::from(expected) != length {
            return no(OTHER_GAME);
        }
    }
    if start > patch.len() {
        return no(EARLY);
    }
    let note = b"@BEGIN_FILE_ID.DIZ";
    let end = patch[start..]
        .windows(note.len())
        .position(|bytes| bytes == note)
        .map_or(patch.len(), |at| start + at);

    let mut source = File::open(rom).map_err(text)?;
    let mut file = File::create_new(out).map_err(text)?;
    std::io::copy(&mut source, &mut file).map_err(text)?;
    if let Some(block) = block.filter(|_| length > PPF_BLOCK + 1024) {
        let mut found = [0u8; 1024];
        source.seek(SeekFrom::Start(PPF_BLOCK)).map_err(text)?;
        source.read_exact(&mut found).map_err(text)?;
        if block != found {
            return no(OTHER_GAME);
        }
    }
    let mut reader = Reader::new(&patch[..end], start);
    while !reader.done() {
        let place = reader.take(wide)?;
        let at = place
            .iter()
            .rev()
            .fold(0u64, |sum, byte| sum << 8 | u64::from(*byte));
        let size = reader.byte()? as usize;
        let data = reader.take(size)?;
        if undo {
            reader.take(size)?;
        }
        // A place far behind the end is no disc image any more.
        if at > length + 64 * 1024 * 1024 {
            return no(DAMAGED);
        }
        file.seek(SeekFrom::Start(at)).map_err(text)?;
        file.write_all(data).map_err(text)?;
    }
    file.flush().map_err(text)
}

// -- xdelta ---------------------------------------------------------------------------

const NEAR: usize = 4;
const SAME: usize = 3 * 256;

#[derive(Clone, Copy)]
enum Act {
    None,
    Add(usize),
    Run,
    Copy(usize, usize),
}

/// RFC 3284, 5.6: what each instruction byte stands for. Size 0 is written out.
fn acts(code: u8) -> [Act; 2] {
    let code = code as usize;
    match code {
        0 => [Act::Run, Act::None],
        1..=18 => [Act::Add(code - 1), Act::None],
        19..=162 => {
            let (mode, size) = ((code - 19) / 16, (code - 19) % 16);
            [
                Act::Copy(if size == 0 { 0 } else { size + 3 }, mode),
                Act::None,
            ]
        }
        163..=234 => {
            let at = code - 163;
            [Act::Add(at / 3 % 4 + 1), Act::Copy(at % 3 + 4, at / 12)]
        }
        235..=246 => {
            let at = code - 235;
            [Act::Add(at % 4 + 1), Act::Copy(4, at / 4 + 6)]
        }
        _ => [Act::Copy(4, code - 247), Act::Add(1)],
    }
}

fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for part in data.chunks(5552) {
        for byte in part {
            a += u32::from(*byte);
            b += a;
        }
        a %= 65521;
        b %= 65521;
    }
    b << 16 | a
}

fn apply_xdelta(rom: &[u8], patch: &[u8], most: usize) -> Done<Vec<u8>> {
    let mut reader = Reader::new(patch, 4);
    let flags = reader.byte()?;
    if flags & 1 != 0 {
        reader.byte()?;
    }
    if flags & 2 != 0 {
        return no("This xdelta patch uses its own code table, which is not supported");
    }
    if flags & 4 != 0 {
        let size = reader.delta_number()?;
        reader.take(size)?;
    }
    if reader.done() {
        return no(EARLY);
    }
    let mut out: Vec<u8> = Vec::new();
    while !reader.done() {
        let window = reader.byte()?;
        let mut piece = 0..0;
        if window & 3 == 3 {
            return no(DAMAGED);
        }
        if window & 3 != 0 {
            let size = reader.delta_number()?;
            let at = reader.delta_number()?;
            let end = at.checked_add(size).ok_or(DAMAGED)?;
            let whole = if window & 1 != 0 {
                rom.len()
            } else {
                out.len()
            };
            if end > whole {
                return no(OTHER_GAME);
            }
            piece = at..end;
        }
        reader.delta_number()?; // the size of what follows
        let size = reader.delta_number()?;
        let start = out.len();
        let end = start
            .checked_add(size)
            .filter(|end| *end <= most)
            .ok_or(TOO_LARGE)?;
        if reader.byte()? != 0 {
            return no("This xdelta patch is compressed inside; the server can apply it");
        }
        let data_size = reader.delta_number()?;
        let acts_size = reader.delta_number()?;
        let places_size = reader.delta_number()?;
        let sum = if window & 4 != 0 {
            Some(reader.big(4)? as u32)
        } else {
            None
        };
        let mut data = Reader::new(reader.take(data_size)?, 0);
        let mut codes = Reader::new(reader.take(acts_size)?, 0);
        let mut places = Reader::new(reader.take(places_size)?, 0);
        let (mut near, mut next, mut same) = ([0usize; NEAR], 0, [0usize; SAME]);
        while !codes.done() {
            for act in acts(codes.byte()?) {
                let length = match act {
                    Act::None => continue,
                    Act::Run | Act::Add(0) | Act::Copy(0, _) => codes.delta_number()?,
                    Act::Add(size) | Act::Copy(size, _) => size,
                };
                if length > end - out.len() {
                    return no(DAMAGED);
                }
                let mode = match act {
                    Act::Copy(_, mode) => mode,
                    Act::Run => {
                        out.resize(out.len() + length, data.byte()?);
                        continue;
                    }
                    _ => {
                        out.extend_from_slice(data.take(length)?);
                        continue;
                    }
                };
                let here = piece.len() + out.len() - start;
                let at = match mode {
                    0 => Some(places.delta_number()?),
                    1 => here.checked_sub(places.delta_number()?),
                    2..=5 => near[mode - 2].checked_add(places.delta_number()?),
                    _ => Some(same[(mode - 6) * 256 + places.byte()? as usize]),
                }
                .filter(|at| *at < here)
                .ok_or(DAMAGED)?;
                near[next] = at;
                next = (next + 1) % NEAR;
                same[at % SAME] = at;
                // First what lies in the piece of the game, then what this window wrote.
                let from_piece = length.min(piece.len().saturating_sub(at));
                if from_piece > 0 {
                    let from = piece.start + at..piece.start + at + from_piece;
                    if window & 1 != 0 {
                        out.extend_from_slice(&rom[from]);
                    } else {
                        out.extend_from_within(from);
                    }
                }
                let rest = length - from_piece;
                if rest > 0 {
                    let from = start + at + from_piece - piece.len();
                    let to = out.len();
                    out.resize(to + rest, 0);
                    repeat(&mut out, from, to, rest);
                }
            }
        }
        if out.len() != end {
            return no(DAMAGED);
        }
        if sum.is_some_and(|sum| adler32(&out[start..]) != sum) {
            return no(OTHER_GAME);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn number(mut value: usize) -> Vec<u8> {
        let mut out = Vec::new();
        loop {
            let byte = (value & 0x7f) as u8;
            value >>= 7;
            if value == 0 {
                out.push(byte | 0x80);
                return out;
            }
            out.push(byte);
            value -= 1;
        }
    }

    fn sealed(mut body: Vec<u8>, source: &[u8], target: &[u8]) -> Vec<u8> {
        body.extend(crc32fast::hash(source).to_le_bytes());
        body.extend(crc32fast::hash(target).to_le_bytes());
        let own = crc32fast::hash(&body);
        body.extend(own.to_le_bytes());
        body
    }

    fn game() -> Vec<u8> {
        (0..16384usize).map(|at| at as u8).collect()
    }

    fn changed() -> Vec<u8> {
        let mut out = game();
        out[1000..1010].copy_from_slice(b"HELLOWORLD");
        out[9000..9004].copy_from_slice(b"ABCD");
        out.extend(b"tail".repeat(10));
        out
    }

    #[test]
    fn ips_writes_repeats_grows_and_cuts() {
        let mut patch = b"PATCH".to_vec();
        patch.extend(b"\0\0\x02\0\x03ODX"); // three bytes
        patch.extend(b"\0\0\x05\0\0\0\x04z"); // four times z
        patch.extend(b"\0\0\x0a\0\x01!EOF"); // behind the end
        let out = apply_ips(vec![0; 8], &patch, 64).unwrap();
        assert_eq!(out, b"\0\0ODXzzzz\0!");
        patch.extend(b"\0\0\x04");
        assert_eq!(apply_ips(vec![0; 8], &patch, 64).unwrap(), b"\0\0OD");
        assert!(apply_ips(vec![0; 8], &patch[..12], 64).is_err());
        assert!(apply_ips(vec![0; 8], &patch, 10).is_err());
    }

    #[test]
    fn bps_copies_from_both_sides_and_checks_the_game() {
        let source = b"0123456789";
        let target = b"0123xy6789xyxyxyxy";
        let mut body = b"BPS1".to_vec();
        for value in [source.len(), target.len(), 0, 3 << 2, 1 << 2 | 1] {
            body.extend(number(value));
        }
        body.extend(b"xy");
        body.extend(number(3 << 2 | 2)); // four from the game, at 6
        body.extend(number(6 << 1));
        body.extend(number(7 << 2 | 3)); // eight from what was written, at 4 ...
        body.extend(number(4 << 1));
        let wrong = sealed(body.clone(), source, target);
        // "xy6789xy" is not the target, so the checksum refuses it.
        assert!(apply_bps(source, &wrong, 64).is_err());
        let near = body.len() - 2;
        body.truncate(near);
        body.extend(number(1 << 2 | 3)); // two at 4, then six that overlap themselves
        body.extend(number(4 << 1));
        body.extend(number(5 << 2 | 3));
        body.extend(number(4 << 1));
        let patch = sealed(body, source, target);
        assert_eq!(apply_bps(source, &patch, 64).unwrap(), target);

        let mut headed = vec![9; COPIER_HEADER];
        let whole = game();
        headed.extend(&whole);
        let mut body = b"BPS1".to_vec();
        for value in [whole.len(), whole.len(), 0, (whole.len() - 1) << 2] {
            body.extend(number(value));
        }
        let same = sealed(body, &whole, &whole);
        assert_eq!(apply_bps(&headed, &same, 1 << 20).unwrap(), whole);
        assert_eq!(
            apply_bps(b"another game", &same, 1 << 20).unwrap_err(),
            OTHER_GAME
        );
        let mut broken = same.clone();
        broken[6] ^= 1;
        assert_eq!(apply_bps(&whole, &broken, 1 << 20).unwrap_err(), DAMAGED);
        assert!(apply_bps(&whole, &same, 100).is_err());
    }

    #[test]
    fn ups_goes_both_ways() {
        let (source, target) = (b"abcdef".to_vec(), b"abXYefgh".to_vec());
        let mut body = b"UPS1".to_vec();
        body.extend(number(source.len()));
        body.extend(number(target.len()));
        body.extend(number(2));
        body.extend([b'c' ^ b'X', b'd' ^ b'Y', 0]);
        body.extend(number(1));
        body.extend([b'g', b'h', 0]);
        let patch = sealed(body, &source, &target);
        assert_eq!(apply_ups(&source, &patch, 64).unwrap(), target);
        assert_eq!(apply_ups(&target, &patch, 64).unwrap(), source);
        assert_eq!(apply_ups(b"other!", &patch, 64).unwrap_err(), OTHER_GAME);
    }

    #[test]
    fn ppf_changes_a_copy_of_the_image() {
        let temp = tempfile::tempdir().unwrap();
        let rom = temp.path().join("disc.bin");
        std::fs::write(&rom, vec![0u8; 100]).unwrap();
        let patch = temp.path().join("change.ppf");
        let mut body = b"PPF30\x02".to_vec();
        body.extend([b' '; 50]);
        body.extend([0, 0, 1, 0]); // undo data follows each change
        body.extend(7u64.to_le_bytes());
        body.extend(b"\x02ab\0\0@BEGIN_FILE_ID.DIZnote");
        std::fs::write(&patch, &body).unwrap();
        let out = temp.path().join("out.bin");
        apply(&rom, &patch, &out).unwrap();
        let mut expected = vec![0u8; 100];
        expected[7..9].copy_from_slice(b"ab");
        assert_eq!(std::fs::read(&out).unwrap(), expected);
        assert_eq!(std::fs::read(&rom).unwrap(), vec![0u8; 100]);
        assert!(apply(&rom, &patch, &out).is_err());
    }

    /// xdelta3 3.0.11: `-e -S none -s a.bin b.bin`.
    const XDELTA: &[u8] = b"\xd6\xc3\xc4\x00\x04\x11s_b.bin//s_a.bin/\x05\xc6(\x000\x81\x80(\x00\x12\x0e\x05\x86\xe8\xec\x99HELLOWORLDABCDtail\x13\x87h\x0b\x13\xbe6\x05C\xb9T\x05#$\x00\x87r:\x04";

    #[test]
    fn xdelta_reads_what_xdelta3_writes() {
        assert_eq!(apply_xdelta(&game(), XDELTA, 1 << 20).unwrap(), changed());
        let mut other = game();
        other[0] = 1;
        assert_eq!(
            apply_xdelta(&other, XDELTA, 1 << 20).unwrap_err(),
            OTHER_GAME
        );
        assert_eq!(
            apply_xdelta(b"short", XDELTA, 1 << 20).unwrap_err(),
            OTHER_GAME
        );
        assert!(apply_xdelta(&game(), XDELTA, 100).is_err());
        for end in 5..XDELTA.len() {
            assert!(
                apply_xdelta(&game(), &XDELTA[..end], 1 << 20).is_err(),
                "{end}"
            );
        }
    }
}
