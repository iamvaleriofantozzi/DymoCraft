use super::types::*;
use std::{
    io::{Read, Seek, Write},
    path::Path,
    process::{Command, Stdio},
    time::Duration,
};
use wait_timeout::ChildExt;

fn command(binary: &str, args: &[&str], submitting: bool) -> Result<String, AppError> {
    let mut output = tempfile::tempfile().map_err(AppError::io)?;
    let mut child = Command::new(format!("/usr/bin/{binary}"))
        .args(args)
        .env("LC_ALL", "C")
        .env("LANG", "C")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(output.try_clone().map_err(AppError::io)?)
        .spawn()
        .map_err(AppError::io)?;
    let Some(status) = child
        .wait_timeout(Duration::from_secs(15))
        .map_err(AppError::io)?
    else {
        let _ = child.kill();
        let _ = child.wait();
        let code = if submitting {
            "SUBMISSION_UNKNOWN"
        } else {
            "CUPS_TIMEOUT"
        };
        return Err(AppError::new(
            code,
            "CUPS non ha risposto. Controlla la coda prima di riprovare.",
        ));
    };
    if !status.success() {
        let code = if submitting {
            "SUBMISSION_UNKNOWN"
        } else {
            "CUPS_ERROR"
        };
        return Err(AppError::new(
            code,
            "CUPS ha restituito un errore. Controlla la coda di stampa.",
        ));
    }
    output.rewind().map_err(AppError::io)?;
    let mut text = String::new();
    output
        .take(1024 * 1024)
        .read_to_string(&mut text)
        .map_err(AppError::io)?;
    Ok(text)
}

fn option<'a>(output: &'a str, key: &str) -> impl Iterator<Item = &'a str> {
    output
        .lines()
        .filter_map(move |line| {
            let (name, choices) = line.split_once(':')?;
            (name.split('/').next()? == key).then_some(choices)
        })
        .flat_map(str::split_whitespace)
        .map(|token| token.trim_start_matches('*'))
}

fn default_choice<'a>(output: &'a str, key: &str) -> Option<&'a str> {
    output
        .lines()
        .filter_map(|line| {
            let (name, choices) = line.split_once(':')?;
            (name.split('/').next()? == key).then_some(choices)
        })
        .flat_map(str::split_whitespace)
        .find_map(|token| token.strip_prefix('*'))
}

pub fn list() -> Result<Vec<Destination>, AppError> {
    #[cfg(target_os = "windows")]
    return Ok(Vec::new());
    #[cfg(not(target_os = "windows"))]
    Ok(command("lpstat", &["-a"], false)?
        .lines()
        .filter_map(|line| {
            let queue = line.split_whitespace().next()?.to_owned();
            let options = command("lpoptions", &["-p", &queue, "-l"], false).unwrap_or_default();
            let status = command("lpstat", &["-l", "-p", &queue], false).unwrap_or_default();
            let status_lower = status.to_ascii_lowercase();
            let online = !status_lower.contains("offline-report")
                && !status_lower.contains("is offline")
                && !status_lower.contains("disabled since");
            let twin = queue.to_ascii_lowercase().contains("twin_turbo");
            Some(Destination {
                id: queue.clone(),
                label: queue.replace('_', " "),
                transport: "local",
                queue,
                rolls: if twin {
                    vec![Roll::Left, Roll::Right]
                } else {
                    vec![Roll::None]
                },
                default_roll: match default_choice(&options, "InputSlot") {
                    Some("Left") => Some(Roll::Left),
                    Some("Right") => Some(Roll::Right),
                    _ => None,
                },
                online,
            })
        })
        .collect())
}

pub fn submit(request: &PrintRequest, path: &Path) -> Result<String, AppError> {
    let destination = list()?
        .into_iter()
        .find(|queue| queue.id == request.destination_id)
        .ok_or_else(|| AppError::new("DESTINATION_UNAVAILABLE", "La coda non è disponibile."))?;
    let input_slot = match request.roll {
        Roll::Left => "Left",
        Roll::Right => "Right",
        Roll::None => {
            return Err(AppError::new("ROLL_REQUIRED", "Seleziona la bobina."));
        }
    };
    if !destination.rolls.contains(&request.roll) {
        return Err(AppError::new(
            "ROLL_UNAVAILABLE",
            "La stampante non espone questa bobina.",
        ));
    }
    let options = command("lpoptions", &["-p", &destination.queue, "-l"], false)?;
    let page_size = page_size(&options, request.page_width_um, request.page_height_um)?;
    let title = format!("DymoCraft {}", request.request_id);
    let path = path
        .to_str()
        .ok_or_else(|| AppError::new("INVALID_PATH", "Percorso PDF non valido."))?;
    let mut args = print_args(&destination.queue, &title, path, input_slot, &page_size);
    if option(&options, "DymoPrintQuality").any(|choice| choice == "Graphics") {
        args.push("-o".to_owned());
        args.push("DymoPrintQuality=Graphics".to_owned());
    }
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let result = command("lp", &args, true)?;
    job_id(&result, &destination.queue)
}

pub fn advance(destination_id: &str, roll: Roll) -> Result<String, AppError> {
    let queue = list()?
        .into_iter()
        .find(|queue| queue.id == destination_id)
        .ok_or_else(|| {
            AppError::new("DESTINATION_UNAVAILABLE", "La coda USB non è disponibile.")
        })?;
    if queue.rolls != [Roll::Left, Roll::Right] {
        return Err(AppError::new(
            "FEED_UNAVAILABLE",
            "Avanzamento disponibile sulla Twin Turbo collegata al Mac.",
        ));
    }
    let device = command("lpstat", &["-v", &queue.queue], false)?;
    if !device
        .split_whitespace()
        .any(|token| token.to_ascii_lowercase().starts_with("usb://dymo/"))
    {
        return Err(AppError::new(
            "FEED_UNAVAILABLE",
            "L’avanzamento richiede il collegamento USB diretto.",
        ));
    }
    let bytes = advance_bytes(roll)?;
    let mut file = tempfile::NamedTempFile::new().map_err(AppError::io)?;
    file.write_all(&bytes).map_err(AppError::io)?;
    let path = file
        .path()
        .to_str()
        .ok_or_else(|| AppError::new("INVALID_PATH", "Percorso non valido."))?;
    let result = command(
        "lp",
        &[
            "-d",
            &queue.queue,
            "-n",
            "1",
            "-o",
            "raw",
            "-t",
            "DymoCraft: avanzamento etichetta",
            path,
        ],
        true,
    )?;
    job_id(&result, &queue.queue)
}

fn advance_bytes(roll: Roll) -> Result<[u8; 5], AppError> {
    let side = match roll {
        Roll::Left => b'1',
        Roll::Right => b'2',
        Roll::None => {
            return Err(AppError::new(
                "FEED_UNAVAILABLE",
                "Seleziona la bobina da far avanzare.",
            ));
        }
    };
    Ok([0x1b, b'q', side, 0x1b, b'E'])
}

/// Finds the driver PageSize whose points match the PDF page (1 µm = 72 / 25400 pt).
fn page_size(options: &str, width_um: i64, height_um: i64) -> Result<String, AppError> {
    const TOLERANCE_PT: f64 = 0.5;
    let to_pt = |um: i64| um as f64 * 72.0 / 25_400.0;
    let (width, height) = (to_pt(width_um), to_pt(height_um));
    if let Some(name) = option(options, "PageSize").find(|name| {
        parse_page_size(name).is_some_and(|(w, h)| {
            (w - width).abs() <= TOLERANCE_PT && (h - height).abs() <= TOLERANCE_PT
        })
    }) {
        return Ok(name.to_owned());
    }
    // No named driver size: use the PPD custom size (points), within its PPD limits.
    let custom_offered = option(options, "PageSize").any(|name| name == "Custom.WIDTHxHEIGHT");
    let (min_w, max_w, min_h, max_h) = (1.0, 161.28, 10.0, 7680.0);
    if custom_offered && (min_w..=max_w).contains(&width) && (min_h..=max_h).contains(&height) {
        return Ok(format!("Custom.{width:.2}x{height:.2}"));
    }
    Err(AppError::new(
        "MEDIA_UNSUPPORTED",
        format!(
            "Il driver non può stampare {:.2} × {:.2} mm (fuori dai limiti del PPD).",
            width_um as f64 / 1000.0,
            height_um as f64 / 1000.0
        ),
    ))
}

/// Parses driver names such as `w72h72.1` into points.
fn parse_page_size(name: &str) -> Option<(f64, f64)> {
    let (w, h) = name.strip_prefix('w')?.split_once('h')?;
    let number = |text: &str| text.split('.').next()?.parse::<f64>().ok();
    Some((number(w)?, number(h)?))
}

fn print_args(queue: &str, title: &str, path: &str, input_slot: &str, page_size: &str) -> Vec<String> {
    vec![
        "-d".into(),
        queue.into(),
        "-n".into(),
        "1".into(),
        "-o".into(),
        format!("InputSlot={input_slot}"),
        "-o".into(),
        format!("PageSize={page_size}"),
        "-o".into(),
        "print-scaling=none".into(),
        "-t".into(),
        title.into(),
        path.into(),
    ]
}

fn job_id(output: &str, queue: &str) -> Result<String, AppError> {
    output
        .split_whitespace()
        .find(|word| {
            valid_job(word) && word.rsplit_once('-').is_some_and(|(name, _)| name == queue)
        })
        .map(str::to_owned)
        .ok_or_else(|| {
            AppError::new(
                "SUBMISSION_UNKNOWN",
                "Controlla la coda prima di ristampare.",
            )
        })
}
fn valid_job(job: &str) -> bool {
    job.rsplit_once('-').is_some_and(|(queue, id)| {
        !queue.starts_with('-')
            && !queue.is_empty()
            && queue
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_.-".contains(&c))
            && id.parse::<u32>().is_ok()
    })
}
pub fn status(job: &str) -> Result<String, AppError> {
    if !valid_job(job) {
        return Err(AppError::new(
            "INVALID_JOB",
            "Identificativo lavoro non valido.",
        ));
    }
    let active = command("lpstat", &["-W", "not-completed", "-o"], false)?;
    Ok(if active
        .lines()
        .any(|line| line.split_whitespace().next() == Some(job))
    {
        "in coda"
    } else {
        "non presente tra i lavori attivi"
    }
    .into())
}
pub fn cancel(job: &str) -> Result<(), AppError> {
    if !valid_job(job) {
        return Err(AppError::new(
            "INVALID_JOB",
            "Identificativo lavoro non valido.",
        ));
    }
    command("cancel", &[job], false)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn constructs_an_unscaled_single_copy_on_the_chosen_roll() {
        let args = print_args("Twin", "DymoCraft proof", "/tmp/file with spaces.pdf", "Left", "w72h72.1");
        assert_eq!(&args[..4], ["-d", "Twin", "-n", "1"]);
        assert!(args.contains(&"InputSlot=Left".to_owned()));
        assert!(args.contains(&"PageSize=w72h72.1".to_owned()));
        assert!(args.contains(&"print-scaling=none".to_owned()));
        assert_eq!(args[12], "/tmp/file with spaces.pdf");
    }

    #[test]
    fn matches_the_driver_page_size_by_points() {
        let options = "PageSize/Media Size: w72h72 *w72h72.1 w154h64 w162h90 Custom.WIDTHxHEIGHT\n";
        assert_eq!(page_size(options, 25_400, 25_400).unwrap(), "w72h72");
        assert_eq!(page_size(options, 54_331, 22_578).unwrap(), "w154h64");
        // 38.10 × 9.525 mm has no named size: falls back to the PPD custom size in points.
        assert_eq!(page_size(options, 38_100, 9_525).unwrap(), "Custom.108.00x27.00");
        assert_eq!(page_size(options, 200_000, 9_525).unwrap_err().code, "MEDIA_UNSUPPORTED");
    }

    #[test]
    fn rejects_custom_size_when_the_driver_has_no_custom_option() {
        let options = "PageSize/Media Size: w72h72 *w72h72.1\n";
        assert_eq!(page_size(options, 38_100, 9_525).unwrap_err().code, "MEDIA_UNSUPPORTED");
    }


    #[test]
    fn advances_only_the_requested_roll() {
        assert_eq!(advance_bytes(Roll::Left).unwrap(), *b"\x1bq1\x1bE");
        assert_eq!(advance_bytes(Roll::Right).unwrap(), *b"\x1bq2\x1bE");
        assert!(advance_bytes(Roll::None).is_err());
    }

    #[test]
    fn recognizes_a_job_independently_of_the_cups_language() {
        assert_eq!(
            job_id("L’id richiesto è Twin-13 (1 file/i).", "Twin").unwrap(),
            "Twin-13"
        );
        assert_eq!(
            job_id("Twin-Fallback-14", "Twin").unwrap_err().code,
            "SUBMISSION_UNKNOWN"
        );
    }
}
